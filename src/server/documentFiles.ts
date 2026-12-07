import fs from 'node:fs';
import path from 'node:path';
import { Document as DocxDocument, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import PDFDocument from 'pdfkit';
import PptxGenJS from 'pptxgenjs';
import * as XLSX from 'xlsx';
import {
  analyzeSpreadsheetTables,
  detectMagicSignature,
  extractCsvOrMarkdownTables,
} from '../engine/documentEngine';
import { computeSha256Hex } from '../engine/securityCrypto';
import { ExtractedTable, SpreadsheetAnalysis } from '../engine/types';

export interface ParsedDocumentOutput {
  extractedText: string;
  summary: string;
  tables: ExtractedTable[];
  spreadsheet?: SpreadsheetAnalysis;
  parserUsed: string;
  embeddedAssetsNote?: string;
  needsVisionOrPdfOcr?: boolean;
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

async function loadSafeZip(buffer: Buffer): Promise<{ zip: JSZip; mediaFiles: string[] }> {
  const zip = await JSZip.loadAsync(buffer);
  const entryNames = Object.keys(zip.files);
  if (entryNames.length > 350) {
    throw new Error('Archive exceeds maximum entry limit (350 entries) — zip-bomb protection triggered.');
  }

  let totalUncompressed = 0;
  const mediaFiles: string[] = [];

  for (const name of entryNames) {
    const file = zip.files[name];
    if (name.includes('..') || path.isAbsolute(name)) {
      throw new Error(`Unsafe archive entry path rejected: ${name}`);
    }
    if (/\.(exe|bat|vbs|ps1|bin|dll|scr)$/i.test(name) || /vbaProject\.bin/i.test(name)) {
      throw new Error(`Blocked macro/executable payload inside office archive (${name}).`);
    }
    if (/\/media\//i.test(name)) {
      mediaFiles.push(path.basename(name));
    }
    if (!file.dir && name.endsWith('.xml')) {
      const content = await file.async('string');
      totalUncompressed += content.length;
      if (totalUncompressed > 45 * 1024 * 1024) {
        throw new Error('Archive expanded XML size exceeded 45 MB safety cap.');
      }
      if (/<!ENTITY\s+/i.test(content) || /<!DOCTYPE[^>]+SYSTEM/i.test(content)) {
        throw new Error(`Blocked XXE XML entity inside archive (${name}).`);
      }
    }
  }
  return { zip, mediaFiles };
}

function extractReadableTextFromLegacyBinary(buffer: Buffer): string {
  // Scan ASCII and UTF-16LE runs inside legacy OLE2 .doc / .ppt binaries safely
  const asciiRuns = buffer.toString('latin1').match(/[\x20-\x7E\r\n]{6,}/g) ?? [];
  const filtered = asciiRuns
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 6 &&
        /[a-zA-Z]{3,}/.test(s) &&
        !/^(Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|1Table|MsoDataStore|Microsoft)/i.test(
          s
        )
    );
  return Array.from(new Set(filtered)).slice(0, 400).join('\n');
}

function extractFallbackPdfStrings(buffer: Buffer): string {
  const latin = buffer.toString('latin1');
  const literals = latin.match(/\(([^()\\]{4,180})\)/g) ?? [];
  const clean = literals
    .map((m) => m.slice(1, -1).replace(/[^\x20-\x7E\r\n]/g, ' ').trim())
    .filter((s) => /[a-zA-Z0-9]{2,}/.test(s));
  return clean.slice(0, 400).join('\n');
}

export async function parseUploadedDocumentBuffer(params: {
  name: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<ParsedDocumentOutput> {
  const magic = detectMagicSignature(params.buffer, params.name);
  if (!magic.valid) {
    throw new Error(magic.reason || 'Document failed magic-byte security validation.');
  }

  const ext = params.name.split('.').pop()?.toLowerCase() ?? '';

  // 1. Plain Text / Markdown / JSON / CSV
  if (ext === 'txt' || ext === 'md' || ext === 'csv' || ext === 'json') {
    const raw = params.buffer.toString('utf8');
    let extractedText = raw;
    if (ext === 'json') {
      try {
        extractedText = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        // Preserve raw text if invalid JSON while noting syntax issue
      }
    }
    const tables = extractCsvOrMarkdownTables(extractedText, params.name);
    const spreadsheet = ext === 'csv' && tables.length > 0 ? analyzeSpreadsheetTables(tables) : undefined;
    const firstLines = extractedText.split(/\r?\n/).filter(Boolean).slice(0, 4).join(' ');
    return {
      extractedText,
      summary: firstLines.slice(0, 260) || `${ext.toUpperCase()} document ingested locally.`,
      tables,
      spreadsheet,
      parserUsed: `local-${ext}`,
    };
  }

  // 2. Spreadsheets (.xlsx / .xls) via SheetJS
  if (ext === 'xlsx' || ext === 'xls') {
    if (ext === 'xlsx') {
      await loadSafeZip(params.buffer);
    }
    const workbook = XLSX.read(params.buffer, { type: 'buffer', cellFormula: true });
    const sheetNames = workbook.SheetNames.slice(0, 12);
    const tables: ExtractedTable[] = [];
    const formulasSample: Array<{ cell: string; formula: string; value: string }> = [];
    const textSections: string[] = [];

    for (const sheetName of sheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;

      for (const [addr, cell] of Object.entries(sheet)) {
        if (addr.startsWith('!')) continue;
        const c = cell as XLSX.CellObject;
        if (c && typeof c.f === 'string' && formulasSample.length < 40) {
          formulasSample.push({
            cell: `${sheetName}!${addr}`,
            formula: `=${c.f}`,
            value: String(c.v ?? ''),
          });
        }
      }

      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '' });
      const cleanRows = matrix
        .slice(0, 300)
        .map((row) => (Array.isArray(row) ? row.map((v) => String(v ?? '').trim()) : []));
      if (cleanRows.length > 0) {
        const headers = cleanRows[0].map((h, i) => h || `Column ${i + 1}`);
        const rows = cleanRows.slice(1).filter((r) => r.some(Boolean));
        if (headers.length > 0) {
          tables.push({ title: sheetName, headers, rows });
        }
        const previewLines = [
          `--- Sheet ${sheetName} ---`,
          headers.join(' | '),
          ...rows.slice(0, 120).map((r) => r.join(' | ')),
        ];
        textSections.push(previewLines.join('\n'));
      }
    }

    const spreadsheet = analyzeSpreadsheetTables(tables, formulasSample, sheetNames);
    const extractedText = textSections.join('\n\n') || 'Spreadsheet contained no readable cells.';
    return {
      extractedText,
      summary: `Parsed ${sheetNames.length} sheet(s), ${spreadsheet?.rowCount ?? 0} rows, ${formulasSample.length} formula(s).`,
      tables,
      spreadsheet,
      parserUsed: `xlsx-sheetjs (${ext})`,
    };
  }

  // 3. Word OOXML (.docx) via mammoth + jszip
  if (ext === 'docx') {
    const { zip, mediaFiles } = await loadSafeZip(params.buffer);
    const rawResult = await mammoth.extractRawText({ buffer: params.buffer });
    const extractedText = rawResult.value?.trim() || '';

    // Parse XML tables inside word/document.xml
    const tables: ExtractedTable[] = [];
    const docXmlEntry = zip.file('word/document.xml');
    if (docXmlEntry) {
      const xml = await docXmlEntry.async('string');
      const tblMatches = xml.match(/<w:tbl\b[\s\S]*?<\/w:tbl>/g) ?? [];
      tblMatches.slice(0, 10).forEach((tblXml, tIdx) => {
        const rowMatches = tblXml.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) ?? [];
        const parsedRows = rowMatches.map((trXml) => {
          const cellMatches = trXml.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) ?? [];
          return cellMatches.map((tcXml) => {
            const runs = tcXml.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) ?? [];
            return runs.map((r) => decodeXmlEntities(r.replace(/<[^>]+>/g, ''))).join(' ').trim();
          });
        });
        if (parsedRows.length >= 2 && parsedRows[0].length >= 2) {
          tables.push({
            title: `Word Table ${tIdx + 1}`,
            headers: parsedRows[0],
            rows: parsedRows.slice(1, 100),
          });
        }
      });
    }

    const firstLines = extractedText.split(/\r?\n/).filter(Boolean).slice(0, 3).join(' ');
    return {
      extractedText: extractedText || 'DOCX file contained no readable text.',
      summary: firstLines.slice(0, 260) || 'DOCX parsed cleanly.',
      tables,
      parserUsed: 'mammoth+jszip (docx)',
      embeddedAssetsNote:
        mediaFiles.length > 0
          ? `Detected ${mediaFiles.length} embedded media asset(s): ${mediaFiles.slice(0, 5).join(', ')}`
          : undefined,
    };
  }

  // 4. PowerPoint OOXML (.pptx) via jszip slide XML traversal
  if (ext === 'pptx') {
    const { zip, mediaFiles } = await loadSafeZip(params.buffer);
    const slideNames = Object.keys(zip.files)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
      .sort((a, b) => {
        const na = Number(/slide(\d+)\.xml/i.exec(a)?.[1] ?? 0);
        const nb = Number(/slide(\d+)\.xml/i.exec(b)?.[1] ?? 0);
        return na - nb;
      });

    const slideSections: string[] = [];
    for (const sName of slideNames) {
      const slideNum = /slide(\d+)\.xml/i.exec(sName)?.[1] ?? '1';
      const xml = await zip.files[sName].async('string');
      const textRuns = xml.match(/<a:t>([\s\S]*?)<\/a:t>/g) ?? [];
      const texts = textRuns.map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, '')).trim()).filter(Boolean);
      if (texts.length > 0) {
        slideSections.push(`--- Page ${slideNum} ---\n# Slide ${slideNum}\n${texts.join('\n')}`);
      }
    }

    const extractedText = slideSections.join('\n\n') || 'PPTX slides contained no extractable text runs.';
    return {
      extractedText,
      summary: `Extracted ${slideNames.length} slide(s) from PPTX presentation.`,
      tables: [],
      parserUsed: 'jszip-ooxml (pptx)',
      embeddedAssetsNote:
        mediaFiles.length > 0
          ? `Detected ${mediaFiles.length} embedded slide media asset(s): ${mediaFiles.slice(0, 5).join(', ')}`
          : undefined,
    };
  }

  // 5. Legacy OLE2 binary (.doc / .ppt)
  if (ext === 'doc' || ext === 'ppt') {
    const legacyText = extractReadableTextFromLegacyBinary(params.buffer);
    return {
      extractedText:
        legacyText ||
        `Legacy binary .${ext} file contains complex OLE2 streams without plain text runs; re-save as .docx/.pptx/.pdf for full structural extraction.`,
      summary: legacyText
        ? `Extracted ${legacyText.split(/\r?\n/).length} readable text lines from legacy .${ext} stream.`
        : `Legacy binary .${ext} parsed with limited plain-text recovery.`,
      tables: [],
      parserUsed: `ole2-text-scanner (.${ext})`,
      embeddedAssetsNote:
        'Legacy binary OLE2 containers preserve fewer structural tables/styles than modern .docx/.pptx/.pdf formats.',
    };
  }

  // 6. PDF & Scanned Images (defer to Gemini OCR / multimodal when online, fallback text stream if offline)
  const fallbackPdf = ext === 'pdf' ? extractFallbackPdfStrings(params.buffer) : '';
  return {
    extractedText: fallbackPdf,
    summary: '',
    tables: [],
    parserUsed: ext === 'pdf' ? 'gemini-pdf-ocr' : 'gemini-image-ocr',
    needsVisionOrPdfOcr: true,
  };
}

export interface DocumentGenerateInput {
  title: string;
  format: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx';
  sections: Array<{ heading: string; body: string }>;
  table?: ExtractedTable;
}

export async function createGeneratedDocumentBuffer(input: DocumentGenerateInput): Promise<{
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}> {
  const safeBase =
    input.title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'omegax-document';

  if (input.format === 'csv') {
    const escapeCsv = (val: string) =>
      /[",\n\r]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
    const lines: string[] = [];
    if (input.table && input.table.headers.length > 0) {
      lines.push(input.table.headers.map(escapeCsv).join(','));
      for (const row of input.table.rows) {
        lines.push(row.map((c) => escapeCsv(String(c ?? ''))).join(','));
      }
    } else {
      lines.push('Section,Content');
      for (const sec of input.sections) {
        lines.push(`${escapeCsv(sec.heading)},${escapeCsv(sec.body)}`);
      }
    }
    return {
      buffer: Buffer.from(lines.join('\n'), 'utf8'),
      fileName: `${safeBase}.csv`,
      mimeType: 'text/csv; charset=utf-8',
    };
  }

  if (input.format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    const aoa: string[][] =
      input.table && input.table.headers.length > 0
        ? [input.table.headers, ...input.table.rows]
        : [['Title', input.title], ['Section', 'Content'], ...input.sections.map((s) => [s.heading, s.body])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'OMEGAX Data');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    return {
      buffer: buf,
      fileName: `${safeBase}.xlsx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  if (input.format === 'docx') {
    const children: Array<Paragraph | Table> = [
      new Paragraph({
        text: input.title,
        heading: HeadingLevel.TITLE,
      }),
    ];

    for (const sec of input.sections) {
      children.push(
        new Paragraph({
          text: sec.heading,
          heading: HeadingLevel.HEADING_2,
        }),
        new Paragraph({
          children: [new TextRun(sec.body)],
        })
      );
    }

    if (input.table && input.table.headers.length > 0) {
      const tableRows = [
        new TableRow({
          children: input.table.headers.map(
            (h) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: h, bold: true })] })] })
          ),
        }),
        ...input.table.rows.map(
          (row) =>
            new TableRow({
              children: row.map((cell) => new TableCell({ children: [new Paragraph(String(cell ?? ''))] })),
            })
        ),
      ];
      children.push(new Table({ rows: tableRows }));
    }

    const doc = new DocxDocument({ sections: [{ children }] });
    const buf = await Packer.toBuffer(doc);
    return {
      buffer: buf,
      fileName: `${safeBase}.docx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  if (input.format === 'pptx') {
    const pptx = new PptxGenJS();
    pptx.title = input.title;
    pptx.author = 'OMEGAX AI';

    const titleSlide = pptx.addSlide();
    titleSlide.addText(input.title, {
      x: 0.7,
      y: 1.8,
      w: 8.6,
      h: 1.2,
      fontSize: 28,
      bold: true,
      color: '1E293B',
    });
    titleSlide.addText(`Generated by OMEGAX AI · ${new Date().toLocaleDateString()}`, {
      x: 0.7,
      y: 3.1,
      w: 8.6,
      h: 0.5,
      fontSize: 13,
      color: '475569',
    });

    for (const sec of input.sections.slice(0, 12)) {
      const slide = pptx.addSlide();
      slide.addText(sec.heading, {
        x: 0.6,
        y: 0.5,
        w: 8.8,
        h: 0.7,
        fontSize: 22,
        bold: true,
        color: '1D4ED8',
      });
      slide.addText(sec.body.slice(0, 1400), {
        x: 0.6,
        y: 1.4,
        w: 8.8,
        h: 3.8,
        fontSize: 14,
        color: '1E293B',
        valign: 'top',
      });
    }

    if (input.table && input.table.headers.length > 0) {
      const tblSlide = pptx.addSlide();
      tblSlide.addText(input.table.title || 'Data Table', {
        x: 0.6,
        y: 0.4,
        w: 8.8,
        h: 0.6,
        fontSize: 20,
        bold: true,
        color: '1D4ED8',
      });
      const tableData = [
        input.table.headers.map((h) => ({ text: h, options: { bold: true, fill: { color: 'EFF6FF' } } })),
        ...input.table.rows.slice(0, 10).map((r) => r.map((c) => ({ text: String(c ?? '') }))),
      ];
      tblSlide.addTable(tableData, { x: 0.6, y: 1.2, w: 8.8, fontSize: 11, border: { color: 'CBD5E1', pt: 1 } });
    }

    const out = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
    return {
      buffer: Buffer.from(out),
      fileName: `${safeBase}.pptx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    };
  }

  // PDF generation via pdfkit
  const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).font('Helvetica-Bold').text(input.title, { align: 'left' });
    doc.moveDown(0.5);
    doc.fontSize(9).font('Helvetica').fillColor('#64748b').text(`Generated by OMEGAX AI · ${new Date().toISOString()}`);
    doc.fillColor('#0f172a').moveDown(1);

    for (const sec of input.sections) {
      doc.fontSize(13).font('Helvetica-Bold').text(sec.heading);
      doc.moveDown(0.25);
      doc.fontSize(10.5).font('Helvetica').text(sec.body, { lineGap: 3 });
      doc.moveDown(0.8);
    }

    if (input.table && input.table.headers.length > 0) {
      doc.fontSize(12).font('Helvetica-Bold').text(input.table.title || 'Table Data');
      doc.moveDown(0.3);
      doc.fontSize(9.5).font('Helvetica-Bold').text(input.table.headers.join('  |  '));
      doc.font('Helvetica');
      for (const row of input.table.rows.slice(0, 40)) {
        doc.text(row.join('  |  '));
      }
    }

    doc.end();
  });

  return {
    buffer: pdfBuffer,
    fileName: `${safeBase}.pdf`,
    mimeType: 'application/pdf',
  };
}

export function verifyAndSaveGeneratedArtifact(params: {
  artifactsDir: string;
  fileName: string;
  buffer: Buffer;
  format: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx';
}): { fullPath: string; sizeBytes: number; sha256: string; verified: boolean } {
  if (!fs.existsSync(params.artifactsDir)) {
    fs.mkdirSync(params.artifactsDir, { recursive: true });
  }
  const safeName = `${Date.now()}-${path.basename(params.fileName).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const fullPath = path.resolve(params.artifactsDir, safeName);
  fs.writeFileSync(fullPath, params.buffer);

  const diskBytes = fs.readFileSync(fullPath);
  const magic = detectMagicSignature(diskBytes, safeName);
  const verified = fs.existsSync(fullPath) && diskBytes.length > 0 && magic.valid;

  if (!verified) {
    throw new Error(`Generated ${params.format.toUpperCase()} failed disk byte verification.`);
  }

  return {
    fullPath,
    sizeBytes: diskBytes.length,
    sha256: computeSha256Hex(diskBytes),
    verified,
  };
}
