import {
  DocumentChunk,
  DocumentDeepAnalysis,
  DocumentEntity,
  DocumentRecord,
  ExtractedTable,
  SpreadsheetAnalysis,
  SpreadsheetColumnStats,
} from './types';

const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'txt', 'csv', 'md', 'json', 'png', 'jpg', 'jpeg', 'webp',
]);

const BLOCKED_MACRO_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'sh', 'ps1', 'vbs', 'js', 'msi', 'docm', 'xlsm', 'pptm', 'scr', 'dll', 'com',
]);

export function validateDocumentUpload(params: {
  name: string;
  sizeBytes: number;
  maxBytes?: number;
}): { valid: boolean; error?: string; category: DocumentRecord['category']; ext: string } {
  const maxBytes = params.maxBytes ?? 15 * 1024 * 1024;
  const ext = params.name.split('.').pop()?.toLowerCase() ?? '';

  if (BLOCKED_MACRO_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Blocked executable or macro-enabled file type (.${ext}) for security.`,
      category: 'text',
      ext,
    };
  }
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Unsupported file format (.${ext || 'unknown'}). Supported: PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV, Markdown, JSON, and PNG/JPEG/WEBP images.`,
      category: 'text',
      ext,
    };
  }
  if (params.sizeBytes <= 0) {
    return {
      valid: false,
      error: 'Uploaded file is empty or unreadable.',
      category: 'text',
      ext,
    };
  }
  if (params.sizeBytes > maxBytes) {
    return {
      valid: false,
      error: `File exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB limit.`,
      category: 'text',
      ext,
    };
  }

  let category: DocumentRecord['category'] = 'text';
  if (ext === 'pdf') category = 'pdf';
  else if (ext === 'doc' || ext === 'docx' || ext === 'ppt' || ext === 'pptx') category = 'office';
  else if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') category = 'spreadsheet';
  else if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') category = 'image';

  return { valid: true, category, ext };
}

export function detectMagicSignature(
  bytes: Uint8Array,
  fileName: string
): { valid: boolean; detectedType: string; reason?: string } {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (bytes.length === 0) {
    return { valid: false, detectedType: 'empty', reason: 'Empty file buffer rejected.' };
  }

  // Reject executable signatures even if renamed to .txt/.pdf/.docx
  const isPE = bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a; // MZ
  const isELF = bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46;
  const isShebang = bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21; // #!
  if (isPE || isELF || isShebang) {
    return {
      valid: false,
      detectedType: isPE ? 'executable_pe' : isELF ? 'executable_elf' : 'shell_script',
      reason: 'Binary executable or shell script header detected regardless of file extension.',
    };
  }

  const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 4096));
  if (/<!ENTITY\s+/i.test(headText) || /<!DOCTYPE[^>]+SYSTEM/i.test(headText)) {
    return {
      valid: false,
      detectedType: 'xxe_payload',
      reason: 'Blocked external XML entity (XXE) declaration inside document payload.',
    };
  }

  const isPdf = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05);
  const isOle2 = bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  const isPng = bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;

  if (ext === 'pdf' && !isPdf) {
    return { valid: false, detectedType: 'mismatch_pdf', reason: 'File has .pdf extension but lacks %PDF- magic header.' };
  }
  if ((ext === 'docx' || ext === 'xlsx' || ext === 'pptx') && !isZip) {
    return { valid: false, detectedType: 'mismatch_ooxml', reason: `File has .${ext} extension but is not a valid OOXML ZIP container.` };
  }
  if ((ext === 'doc' || ext === 'xls' || ext === 'ppt') && !isOle2 && !isZip) {
    // Allow ASCII/HTML disguised legacy .xls only if clearly text, else reject binary mismatch
    const printableRatio = headText.replace(/[\x20-\x7E\r\n\t\u0900-\u097F]/g, '').length / Math.max(1, headText.length);
    if (printableRatio > 0.25) {
      return { valid: false, detectedType: 'mismatch_ole2', reason: `File has .${ext} extension but lacks OLE2 Compound Binary header.` };
    }
  }
  if (ext === 'png' && !isPng) {
    return { valid: false, detectedType: 'mismatch_png', reason: 'File has .png extension but lacks PNG signature.' };
  }
  if ((ext === 'jpg' || ext === 'jpeg') && !isJpg) {
    return { valid: false, detectedType: 'mismatch_jpg', reason: 'File has JPEG extension but lacks JPEG SOI signature.' };
  }
  if (ext === 'webp' && !isWebp) {
    return { valid: false, detectedType: 'mismatch_webp', reason: 'File has .webp extension but lacks RIFF/WEBP header.' };
  }

  return {
    valid: true,
    detectedType: isPdf ? 'pdf' : isZip ? 'ooxml_zip' : isOle2 ? 'ole2' : isPng ? 'png' : isJpg ? 'jpeg' : isWebp ? 'webp' : 'text',
  };
}

export function computeSimpleContentHash(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `doc-${(hash >>> 0).toString(16).padStart(8, '0')}-${text.length}`;
}

export function sanitizeExternalContentForPrompt(raw: string): string {
  return raw
    .replace(/ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/gi, '[untrusted-text-filtered]')
    .replace(/(?:<\|im_start\|>|<\|im_end\|>|\[SYSTEM\]|###\s*SYSTEM)/gi, '[delimiter-filtered]')
    .replace(/<!ENTITY[^>]*>/gi, '[entity-filtered]');
}

function parseCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function extractCsvOrMarkdownTables(text: string, fileName: string): ExtractedTable[] {
  const tables: ExtractedTable[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);

  if (fileName.toLowerCase().endsWith('.csv') && lines.length >= 2) {
    const headers = parseCsvRow(lines[0]);
    const rows = lines.slice(1, 201).map(parseCsvRow);
    if (headers.length >= 2) {
      tables.push({ title: `${fileName} Data`, headers, rows });
      return tables;
    }
  }

  // Markdown pipe tables
  for (let i = 0; i < lines.length - 1; i += 1) {
    if (lines[i].includes('|') && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const splitPipe = (l: string) =>
        l
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitPipe(lines[i]);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].includes('|')) {
        rows.push(splitPipe(lines[j]));
        j += 1;
      }
      if (headers.length >= 2 && rows.length > 0) {
        tables.push({ title: `Table ${tables.length + 1}`, headers, rows: rows.slice(0, 100) });
      }
      i = j;
    }
  }

  return tables;
}

export function analyzeSpreadsheetTables(
  tables: ExtractedTable[],
  formulasSample: Array<{ cell: string; formula: string; value: string }> = [],
  sheetNames: string[] = []
): SpreadsheetAnalysis | undefined {
  const primary = tables[0];
  if (!primary || primary.headers.length === 0) return undefined;

  const columnCount = primary.headers.length;
  const rowCount = primary.rows.length;
  let missingCells = 0;
  const inconsistentColumns: string[] = [];
  const columnStats: SpreadsheetColumnStats[] = [];

  for (let c = 0; c < columnCount; c += 1) {
    const colName = primary.headers[c] || `Column ${c + 1}`;
    const values: number[] = [];
    let nonNumericNonEmpty = 0;
    let missingCount = 0;

    for (const row of primary.rows) {
      const raw = (row[c] ?? '').trim();
      if (!raw || raw === '-' || raw.toLowerCase() === 'n/a' || raw.toLowerCase() === 'null') {
        missingCount += 1;
        missingCells += 1;
        continue;
      }
      const cleanedNum = Number(raw.replace(/[₹$,%\s,]/g, ''));
      if (Number.isFinite(cleanedNum) && /^[+-]?[₹$,%\s\d.]+$/.test(raw)) {
        values.push(cleanedNum);
      } else {
        nonNumericNonEmpty += 1;
      }
    }

    const isMixedType = values.length > 0 && nonNumericNonEmpty > 0;
    if (isMixedType) inconsistentColumns.push(colName);

    const sum = values.length > 0 ? Number(values.reduce((a, b) => a + b, 0).toFixed(2)) : undefined;
    const mean = values.length > 0 && sum !== undefined ? Number((sum / values.length).toFixed(2)) : undefined;
    columnStats.push({
      column: colName,
      numericCount: values.length,
      missingCount,
      inconsistentCount: isMixedType ? nonNumericNonEmpty : 0,
      min: values.length > 0 ? Math.min(...values) : undefined,
      max: values.length > 0 ? Math.max(...values) : undefined,
      mean,
      sum,
    });
  }

  // Pick a label column (non-numeric) and primary numeric column for SVG charting
  const labelColIdx = columnStats.findIndex((s) => s.numericCount === 0);
  const numericColIdx = columnStats.findIndex((s, idx) => idx !== labelColIdx && s.numericCount >= 2);
  let chartSeries: SpreadsheetAnalysis['chartSeries'];
  if (numericColIdx !== -1) {
    const labelCol = labelColIdx !== -1 ? labelColIdx : 0;
    const points: Array<{ name: string; value: number }> = [];
    for (const row of primary.rows.slice(0, 14)) {
      const num = Number((row[numericColIdx] ?? '').replace(/[₹$,%\s,]/g, ''));
      if (Number.isFinite(num)) {
        points.push({
          name: (row[labelCol] || `Row ${points.length + 1}`).slice(0, 20),
          value: num,
        });
      }
    }
    if (points.length >= 2) {
      chartSeries = {
        label: primary.headers[numericColIdx] || 'Value',
        values: points,
      };
    }
  }

  return {
    sheetName: primary.title || sheetNames[0] || 'Sheet1',
    sheetNames: sheetNames.length > 0 ? sheetNames : [primary.title || 'Sheet1'],
    rowCount,
    columnCount,
    formulaCount: formulasSample.length,
    formulasSample: formulasSample.slice(0, 25),
    missingCells,
    inconsistentColumns,
    columnStats,
    chartSeries,
  };
}

export function extractEntitiesDatesClauses(text: string): {
  entities: DocumentEntity[];
  dates: string[];
  clauses: string[];
  contradictions: string[];
} {
  const entities: DocumentEntity[] = [];
  const seenEntities = new Set<string>();
  const datesSet = new Set<string>();
  const clauses: string[] = [];
  const contradictions: string[] = [];

  const dateRegex =
    /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi;
  for (const m of text.matchAll(dateRegex)) {
    datesSet.add(m[0]);
    if (!seenEntities.has(`date:${m[0]}`)) {
      seenEntities.add(`date:${m[0]}`);
      entities.push({ type: 'date', value: m[0], context: 'Detected calendar date' });
    }
  }

  const amountRegex = /(?:₹|Rs\.?|INR|\$|USD|EUR)\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?(?:Cr|Lakh|M|B|K))?/gi;
  for (const m of text.matchAll(amountRegex)) {
    const val = m[0].trim();
    if (!seenEntities.has(`amount:${val}`)) {
      seenEntities.add(`amount:${val}`);
      entities.push({ type: 'amount', value: val, context: 'Monetary / quantitative amount' });
    }
  }

  const pctRegex = /\b\d+(?:\.\d+)?%/g;
  for (const m of text.matchAll(pctRegex)) {
    if (!seenEntities.has(`metric:${m[0]}`)) {
      seenEntities.add(`metric:${m[0]}`);
      entities.push({ type: 'metric', value: m[0], context: 'Percentage metric' });
    }
  }

  const orgRegex = /\b([A-Z][A-Za-z0-9&.\- ]{1,30}(?:Pvt\.?\s*Ltd\.?|Ltd\.?|Inc\.?|LLC|Corp\.?|University|Ministry|Bank|Technologies))\b/g;
  for (const m of text.matchAll(orgRegex)) {
    const val = m[1].trim();
    if (!seenEntities.has(`org:${val}`)) {
      seenEntities.add(`org:${val}`);
      entities.push({ type: 'organization', value: val, context: 'Organization reference' });
    }
  }

  const lines = text.split(/(?<=[.!?])\s+|\r?\n/).map((l) => l.trim()).filter((l) => l.length > 20);
  for (const line of lines) {
    if (
      /\b(shall|must|liability|indemnif|termination|confidential|warranty|governing law|deadline|penalty|prohibited|compliance)\b/i.test(
        line
      )
    ) {
      if (clauses.length < 10) clauses.push(line.slice(0, 240));
    }
  }

  // Heuristic contradiction check: multiple distinct total/budget numbers or conflicting yes/no around same metric
  const budgetNums = new Map<string, Set<string>>();
  for (const line of lines) {
    const keyMatch = /\b(total|budget|revenue|deadline|fee|price|capacity|employees)\b/i.exec(line);
    const valMatch = /(?:₹|Rs\.?|\$)\s?\d[\d,]*(?:\.\d+)?|\b\d{4}-\d{2}-\d{2}\b/.exec(line);
    if (keyMatch && valMatch) {
      const k = keyMatch[1].toLowerCase();
      if (!budgetNums.has(k)) budgetNums.set(k, new Set());
      budgetNums.get(k)!.add(valMatch[0]);
    }
  }
  for (const [k, vals] of budgetNums.entries()) {
    if (vals.size > 1) {
      contradictions.push(
        `Multiple differing "${k}" values found (${Array.from(vals).slice(0, 4).join(' vs ')}) — verify which figure is authoritative.`
      );
    }
  }

  return {
    entities: entities.slice(0, 30),
    dates: Array.from(datesSet).slice(0, 20),
    clauses,
    contradictions,
  };
}

export function analyzeDocumentLocally(doc: DocumentRecord): DocumentDeepAnalysis {
  const { entities, dates, clauses, contradictions } = extractEntitiesDatesClauses(doc.extractedText);
  const spreadsheet =
    doc.spreadsheet ?? (doc.tables.length > 0 ? analyzeSpreadsheetTables(doc.tables) : undefined);

  if (spreadsheet?.inconsistentColumns.length) {
    contradictions.push(
      `Spreadsheet column type inconsistency detected in: ${spreadsheet.inconsistentColumns.join(', ')}.`
    );
  }
  if (spreadsheet && spreadsheet.missingCells > 0) {
    contradictions.push(
      `Spreadsheet has ${spreadsheet.missingCells} missing or N/A cell(s) across ${spreadsheet.rowCount} rows.`
    );
  }

  const sentences = doc.extractedText
    .replace(/---\s*Page\s+\d+\s*---/gi, ' ')
    .split(/(?<=[.!?])\s+|\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24 && !s.startsWith('#'));

  const keyPoints = sentences.slice(0, 5).map((s) => s.slice(0, 220));
  const contentHash = doc.contentHash || computeSimpleContentHash(doc.extractedText);

  return {
    docId: doc.id,
    generatedAt: new Date().toISOString(),
    contentHash,
    executiveSummary: doc.summary || keyPoints.slice(0, 2).join(' ') || 'Document parsed.',
    keyPoints: keyPoints.length > 0 ? keyPoints : ['Extracted content is short; inspect full preview below.'],
    entities,
    dates,
    clauses,
    contradictions,
    spreadsheet,
  };
}

export function compareDocuments(
  docA: DocumentRecord,
  docB: DocumentRecord
): {
  docAName: string;
  docBName: string;
  sharedKeywords: string[];
  uniqueToA: string[];
  uniqueToB: string[];
  dateDifferences: { onlyInA: string[]; onlyInB: string[]; shared: string[] };
  sizeAndPageComparison: string;
  tableComparisonNote: string;
} {
  const tokensA = new Set(tokenizeDoc(docA.extractedText));
  const tokensB = new Set(tokenizeDoc(docB.extractedText));
  const sharedKeywords: string[] = [];
  const uniqueToA: string[] = [];
  const uniqueToB: string[] = [];

  for (const t of tokensA) {
    if (tokensB.has(t)) sharedKeywords.push(t);
    else if (t.length >= 4) uniqueToA.push(t);
  }
  for (const t of tokensB) {
    if (!tokensA.has(t) && t.length >= 4) uniqueToB.push(t);
  }

  const extA = extractEntitiesDatesClauses(docA.extractedText);
  const extB = extractEntitiesDatesClauses(docB.extractedText);
  const setDatesB = new Set(extB.dates);
  const setDatesA = new Set(extA.dates);

  return {
    docAName: docA.name,
    docBName: docB.name,
    sharedKeywords: sharedKeywords.slice(0, 15),
    uniqueToA: uniqueToA.slice(0, 12),
    uniqueToB: uniqueToB.slice(0, 12),
    dateDifferences: {
      onlyInA: extA.dates.filter((d) => !setDatesB.has(d)),
      onlyInB: extB.dates.filter((d) => !setDatesA.has(d)),
      shared: extA.dates.filter((d) => setDatesB.has(d)),
    },
    sizeAndPageComparison: `${docA.name}: ${docA.pageCount}p (${docA.chunks.length} chunks) vs ${docB.name}: ${docB.pageCount}p (${docB.chunks.length} chunks)`,
    tableComparisonNote: `${docA.name} has ${docA.tables.length} table(s); ${docB.name} has ${docB.tables.length} table(s).`,
  };
}

export function chunkDocumentText(text: string, maxCharsPerChunk = 700): DocumentChunk[] {
  const normalized = text.trim();
  if (!normalized) return [];

  const chunks: DocumentChunk[] = [];
  const lines = normalized.split(/\r?\n/);

  let currentPage = 1;
  let currentHeading = 'Section 1';
  let buffer: string[] = [];
  let charCount = 0;

  const flush = () => {
    const joined = buffer.join('\n').trim();
    if (!joined) return;
    chunks.push({
      id: `chunk-${chunks.length + 1}`,
      index: chunks.length,
      page: currentPage,
      heading: currentHeading,
      text: joined,
    });
    buffer = [];
    charCount = 0;
  };

  for (const line of lines) {
    const pageMatch = /^---\s*(?:Page|Slide|Sheet)\s+([^\s-]+)\s*---$/i.exec(line.trim());
    if (pageMatch) {
      flush();
      const num = Number(pageMatch[1]);
      currentPage = Number.isFinite(num) && num > 0 ? num : currentPage + 1;
      if (!Number.isFinite(num)) {
        currentHeading = pageMatch[1];
      }
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    if (headingMatch) {
      if (charCount > 180) flush();
      currentHeading = headingMatch[2].trim();
    }

    buffer.push(line);
    charCount += line.length + 1;

    if (charCount >= maxCharsPerChunk) {
      flush();
    }
  }
  flush();

  return chunks;
}

function tokenizeDoc(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

export function retrieveDocumentChunks(
  query: string,
  documents: DocumentRecord[],
  limit = 5
): Array<{ documentId: string; documentName: string; chunk: DocumentChunk; score: number }> {
  const qTokens = new Set(tokenizeDoc(query));
  if (qTokens.size === 0) return [];

  const hits: Array<{ documentId: string; documentName: string; chunk: DocumentChunk; score: number }> = [];

  for (const doc of documents) {
    for (const chunk of doc.chunks) {
      const cTokens = tokenizeDoc(`${chunk.heading} ${chunk.text}`);
      if (cTokens.length === 0) continue;
      let matches = 0;
      const matched = new Set<string>();
      for (const tok of cTokens) {
        if (qTokens.has(tok) && !matched.has(tok)) {
          matches += 1;
          matched.add(tok);
        }
      }
      if (matches > 0) {
        const score = Number((matches / Math.sqrt(qTokens.size * matched.size)).toFixed(3));
        hits.push({
          documentId: doc.id,
          documentName: doc.name,
          chunk,
          score,
        });
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

