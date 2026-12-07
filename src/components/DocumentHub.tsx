import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  FilePlus2,
  FileText,
  GitCompare,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DocumentDeepAnalysis,
  DocumentRecord,
  GeneratedDocumentArtifact,
  PermissionSettings,
} from '../engine/types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface DocumentHubProps {
  permissions: PermissionSettings;
  documents: DocumentRecord[];
  generatedDocuments?: GeneratedDocumentArtifact[];
  onRefreshState: () => Promise<void>;
}

interface CitationHit {
  documentName: string;
  page: number;
  heading: string;
  score: number;
  excerpt: string;
}

interface ComparisonResult {
  docAName: string;
  docBName: string;
  sharedKeywords: string[];
  uniqueToA: string[];
  uniqueToB: string[];
  dateDifferences: { onlyInA: string[]; onlyInB: string[]; shared: string[] };
  sizeAndPageComparison: string;
  tableComparisonNote: string;
}

type DocSubTab = 'inspect' | 'spreadsheet' | 'compare' | 'generate';

export function DocumentHub({
  permissions,
  documents,
  generatedDocuments = [],
  onRefreshState,
}: DocumentHubProps) {
  const [workspaceFilter, setWorkspaceFilter] = useState<'all' | 'default' | 'work' | 'personal'>('default');
  const [subTab, setSubTab] = useState<DocSubTab>('inspect');
  const [selectedId, setSelectedId] = useState<string>(documents[0]?.id ?? '');
  const [uploading, setUploading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [analyzingDeep, setAnalyzingDeep] = useState(false);
  const [targetLanguage, setTargetLanguage] = useState('');
  const [question, setQuestion] = useState('');
  const [scopeAll, setScopeAll] = useState(false);
  const [qaResult, setQaResult] = useState<{ answer: string; citations: CitationHit[] } | null>(null);
  const [deepCacheNote, setDeepCacheNote] = useState<string | null>(null);

  // Compare state
  const [docAId, setDocAId] = useState<string>(documents[0]?.id ?? '');
  const [docBId, setDocBId] = useState<string>(documents[1]?.id ?? documents[0]?.id ?? '');
  const [compareResult, setCompareResult] = useState<ComparisonResult | null>(null);

  // Generator state
  const [genTitle, setGenTitle] = useState('OMEGAX Intelligence Brief');
  const [genFormat, setGenFormat] = useState<'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx'>('pdf');
  const [genBody, setGenBody] = useState(
    'Executive Summary: Verified intelligence synthesis exported from Document Hub.\n\nKey Metrics: Track budget, timelines, and operational risks cleanly.'
  );
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const workspaceDocs = useMemo(() => {
    if (workspaceFilter === 'all') return documents;
    return documents.filter((d) => (d.workspaceId || 'default') === workspaceFilter);
  }, [documents, workspaceFilter]);

  const selectedDoc = useMemo(
    () => workspaceDocs.find((d) => d.id === selectedId) ?? workspaceDocs[0] ?? null,
    [workspaceDocs, selectedId]
  );

  const totalChunks = useMemo(
    () => workspaceDocs.reduce((acc, d) => acc + d.chunks.length, 0),
    [workspaceDocs]
  );
  const totalKb = useMemo(
    () => Math.round(workspaceDocs.reduce((acc, d) => acc + d.sizeBytes, 0) / 1024),
    [workspaceDocs]
  );

  const activeAnalysis: DocumentDeepAnalysis | undefined = selectedDoc?.analysis;
  const activeSpreadsheet = selectedDoc?.spreadsheet ?? activeAnalysis?.spreadsheet;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);

    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const raw = String(reader.result || '');
          resolve(raw.includes(',') ? raw.split(',')[1] : raw);
        };
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Data,
          sizeBytes: file.size,
          workspaceId: workspaceFilter === 'all' ? 'default' : workspaceFilter,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Document ingestion failed.');

      setSelectedId(data.id);
      setQaResult(null);
      setDeepCacheNote(null);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDeepAnalyze = async () => {
    if (!selectedDoc || analyzingDeep) return;
    setAnalyzingDeep(true);
    setError(null);
    setDeepCacheNote(null);
    try {
      const res = await fetch(`/api/documents/${selectedDoc.id}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetLanguage: targetLanguage || undefined,
          workspaceId: selectedDoc.workspaceId || 'default',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Deep analysis failed.');
      setDeepCacheNote(data.cached ? 'Loaded cached deep analysis (matching content hash).' : 'Deep analysis refreshed.');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deep analysis failed.');
    } finally {
      setAnalyzingDeep(false);
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || asking || workspaceDocs.length === 0) return;
    setAsking(true);
    setError(null);
    try {
      const res = await fetch('/api/documents/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: question.trim(),
          documentId: scopeAll ? undefined : selectedDoc?.id,
          workspaceId: workspaceFilter === 'all' ? undefined : workspaceFilter,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Document Q&A failed.');
      setQaResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document Q&A failed.');
    } finally {
      setAsking(false);
    }
  };

  const handleCompare = async () => {
    if (!docAId || !docBId) return;
    setError(null);
    try {
      const res = await fetch('/api/documents/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docIdA: docAId,
          docIdB: docBId,
          workspaceId: workspaceFilter === 'all' ? undefined : workspaceFilter,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Document comparison failed.');
      setCompareResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comparison failed.');
    }
  };

  const handleGenerateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genTitle.trim() || !genBody.trim() || generating) return;
    setGenerating(true);
    setError(null);
    try {
      const paragraphs = genBody
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);
      const sections = paragraphs.map((p, idx) => {
        const colonIdx = p.indexOf(':');
        if (colonIdx > 2 && colonIdx < 42) {
          return { heading: p.slice(0, colonIdx).trim(), body: p.slice(colonIdx + 1).trim() };
        }
        return { heading: `Section ${idx + 1}`, body: p };
      });

      const res = await fetch('/api/documents/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: genTitle.trim(),
          format: genFormat,
          sections,
          table: selectedDoc?.tables[0],
          workspaceId: workspaceFilter === 'all' ? 'default' : workspaceFilter,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Document creation failed.');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/documents/${id}`, { method: 'DELETE' });
    if (res.ok) {
      if (selectedId === id) setSelectedId('');
      setQaResult(null);
      await onRefreshState();
    }
  };

  const chartMax = useMemo(() => {
    if (!activeSpreadsheet?.chartSeries?.values.length) return 1;
    return Math.max(...activeSpreadsheet.chartSeries.values.map((v) => Math.abs(v.value)), 1);
  }, [activeSpreadsheet]);

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Document Intelligence Hub V7
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Multi-format reading (PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, CSV, Markdown, JSON, OCR images), spreadsheet analytics, contradiction detection, side-by-side compare, and verified file export.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{workspaceDocs.length} Documents</span>
              <span aria-hidden="true">·</span>
              <span>{totalChunks} Indexed Chunks</span>
              <span aria-hidden="true">·</span>
              <span>{totalKb} KB Stored</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="doc-workspace" className="sr-only">
              Document Workspace
            </label>
            <select
              id="doc-workspace"
              value={workspaceFilter}
              onChange={(e) => setWorkspaceFilter(e.target.value as 'all' | 'default' | 'work' | 'personal')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="default">Workspace: Default</option>
              <option value="work">Workspace: Work</option>
              <option value="personal">Workspace: Personal</option>
              <option value="all">All Workspaces</option>
            </select>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md,.json,image/*"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || !permissions.documentAnalysis}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Upload className="h-4 w-4" />
              <span>{uploading ? 'Verifying & Indexing...' : 'Upload Document'}</span>
            </button>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          {(
            [
              { id: 'inspect', label: 'Inspect, Entities & Q&A', icon: FileText },
              { id: 'spreadsheet', label: 'Spreadsheet & Charts', icon: Table2 },
              { id: 'compare', label: 'Compare Docs', icon: GitCompare },
              { id: 'generate', label: `Create Verified Files (${generatedDocuments.length})`, icon: FilePlus2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  subTab === t.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {!permissions.documentAnalysis && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
            Document & Image Analysis is disabled in Security & Audit.
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Document Library Sidebar */}
          <aside className="space-y-3 lg:col-span-4">
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Document Library ({workspaceDocs.length})
            </h3>
            {workspaceDocs.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                Upload a PDF, Office document, spreadsheet, CSV, Markdown, JSON, or image to inspect and query.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {workspaceDocs.map((doc) => {
                  const active = selectedDoc?.id === doc.id;
                  return (
                    <div
                      key={doc.id}
                      className={`flex items-start justify-between gap-2 p-3.5 transition-colors ${
                        active ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(doc.id);
                          setQaResult(null);
                          setDeepCacheNote(null);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-white">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                          <span className="truncate">{doc.name}</span>
                        </div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {doc.category} · {doc.pageCount}p · {doc.chunks.length} chunks
                          {doc.parserUsed ? ` · ${doc.parserUsed}` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(doc.id)}
                        aria-label={`Delete document ${doc.name}`}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Main Sub-Tab Area */}
          <div className="space-y-6 lg:col-span-8">
            {subTab === 'inspect' && (
              <>
                <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      Ask Grounded Document Question
                    </h3>
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                      <input
                        type="checkbox"
                        checked={scopeAll}
                        onChange={(e) => setScopeAll(e.target.checked)}
                      />
                      <span>Search across workspace documents</span>
                    </label>
                  </div>
                  <form onSubmit={handleAsk} className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <label htmlFor="doc-question" className="sr-only">
                      Document question
                    </label>
                    <input
                      id="doc-question"
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Ask a question anchored to exact document pages, slides, or sheets..."
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={!question.trim() || asking || workspaceDocs.length === 0}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>{asking ? 'Searching...' : 'Ask Document'}</span>
                    </button>
                  </form>

                  {qaResult && (
                    <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                      <MarkdownRenderer content={qaResult.answer} />
                      {qaResult.citations.length > 0 && (
                        <div className="space-y-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Exact Page & Section Citations
                          </div>
                          {qaResult.citations.map((c, idx) => (
                            <div key={idx} className="text-xs text-slate-600 dark:text-slate-400">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                [{c.documentName} · Page {c.page} · {c.heading}]
                              </span>{' '}
                              <span className="tabular-nums text-slate-400">({c.score})</span> — {c.excerpt}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {selectedDoc && (
                  <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          {selectedDoc.name}
                        </h3>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {selectedDoc.pageCount} page(s) · {Math.max(1, Math.round(selectedDoc.sizeBytes / 1024))} KB
                          {selectedDoc.contentHash ? ` · Hash ${selectedDoc.contentHash}` : ''}
                          {typeof selectedDoc.ocrConfidence === 'number'
                            ? ` · OCR ${Math.round(selectedDoc.ocrConfidence * 100)}%`
                            : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Translation language"
                          value={targetLanguage}
                          onChange={(e) => setTargetLanguage(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          <option value="">No Translation</option>
                          <option value="Hindi">Translate Summary to Hindi</option>
                          <option value="Hinglish">Translate Summary to Hinglish</option>
                          <option value="English">Translate Summary to English</option>
                        </select>
                        <button
                          type="button"
                          onClick={handleDeepAnalyze}
                          disabled={analyzingDeep}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-700"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>{analyzingDeep ? 'Analyzing...' : 'Deep Analyze & Entities'}</span>
                        </button>
                      </div>
                    </div>

                    {deepCacheNote && (
                      <div className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
                        {deepCacheNote}
                      </div>
                    )}

                    {selectedDoc.embeddedAssetsNote && (
                      <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-950 dark:text-slate-300">
                        {selectedDoc.embeddedAssetsNote}
                      </div>
                    )}

                    <div>
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Executive Summary
                      </div>
                      <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                        {activeAnalysis?.executiveSummary || selectedDoc.summary}
                      </p>
                      {activeAnalysis?.translatedSummary && (
                        <div className="mt-2 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-950 dark:border-blue-800/50 dark:bg-blue-950/30 dark:text-blue-100">
                          <span className="font-semibold">
                            Translated ({activeAnalysis.translatedSummary.targetLanguage}):
                          </span>{' '}
                          {activeAnalysis.translatedSummary.text}
                        </div>
                      )}
                    </div>

                    {activeAnalysis && (
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Key Points ({activeAnalysis.keyPoints.length})
                          </div>
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-400">
                            {activeAnalysis.keyPoints.map((kp, i) => (
                              <li key={i}>{kp}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Entities, Dates & Amounts ({activeAnalysis.entities.length})
                          </div>
                          {activeAnalysis.entities.length === 0 ? (
                            <p className="mt-2 text-xs text-slate-500">No dates or monetary entities detected.</p>
                          ) : (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {activeAnalysis.entities.slice(0, 14).map((ent, i) => (
                                <span
                                  key={i}
                                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                                >
                                  <strong className="uppercase text-slate-500">{ent.type}:</strong> {ent.value}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {activeAnalysis && (activeAnalysis.clauses.length > 0 || activeAnalysis.contradictions.length > 0) && (
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {activeAnalysis.clauses.length > 0 && (
                          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              Important Clauses & Obligations ({activeAnalysis.clauses.length})
                            </div>
                            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-400">
                              {activeAnalysis.clauses.map((cl, i) => (
                                <li key={i}>{cl}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {activeAnalysis.contradictions.length > 0 && (
                          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800/60 dark:bg-amber-950/30">
                            <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                              Detected Inconsistencies / Contradictions
                            </div>
                            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-800 dark:text-amber-300">
                              {activeAnalysis.contradictions.map((c, i) => (
                                <li key={i}>{c}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    {selectedDoc.tables.length > 0 && (
                      <div className="space-y-3">
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Extracted Tables ({selectedDoc.tables.length})
                        </div>
                        {selectedDoc.tables.map((tbl, tIdx) => (
                          <div key={tIdx} className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                                <tr>
                                  {tbl.headers.map((h, hIdx) => (
                                    <th key={hIdx} className="px-3 py-2">
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {tbl.rows.slice(0, 20).map((row, rIdx) => (
                                  <tr key={rIdx}>
                                    {row.map((cell, cIdx) => (
                                      <td key={cIdx} className="px-3 py-2 text-slate-700 dark:text-slate-300">
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Extracted Content Preview
                      </div>
                      <pre className="mt-1.5 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                        {selectedDoc.extractedText.slice(0, 6000)}
                      </pre>
                    </div>
                  </section>
                )}
              </>
            )}

            {subTab === 'spreadsheet' && (
              <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Spreadsheet Analytics, Formulas & Charting
                </h3>
                {!activeSpreadsheet ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Select or upload an XLSX, XLS, CSV, or Markdown-table document to inspect rows, columns, formulas, missing cells, and numeric charts.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Rows × Columns</div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {activeSpreadsheet.rowCount} × {activeSpreadsheet.columnCount}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Formulas Found</div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {activeSpreadsheet.formulaCount}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Missing Cells</div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {activeSpreadsheet.missingCells}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Mixed Columns</div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {activeSpreadsheet.inconsistentColumns.length}
                        </div>
                      </div>
                    </div>

                    {activeSpreadsheet.chartSeries && (
                      <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                        <div className="mb-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Numeric Chart: {activeSpreadsheet.chartSeries.label}
                        </div>
                        <div className="space-y-2">
                          {activeSpreadsheet.chartSeries.values.map((pt, i) => (
                            <div key={i} className="flex items-center gap-3 text-xs">
                              <span className="w-28 truncate text-slate-600 dark:text-slate-400">{pt.name}</span>
                              <div className="flex-1 rounded bg-slate-100 dark:bg-slate-800">
                                <div
                                  className="h-4 rounded bg-blue-600"
                                  style={{ width: `${Math.max(4, Math.round((Math.abs(pt.value) / chartMax) * 100))}%` }}
                                />
                              </div>
                              <span className="w-20 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {pt.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Column</th>
                            <th className="px-3 py-2">Numeric</th>
                            <th className="px-3 py-2">Missing</th>
                            <th className="px-3 py-2">Min / Max</th>
                            <th className="px-3 py-2">Mean / Sum</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {activeSpreadsheet.columnStats.map((col, idx) => (
                            <tr key={idx}>
                              <td className="px-3 py-2 font-medium">{col.column}</td>
                              <td className="px-3 py-2 tabular-nums">{col.numericCount}</td>
                              <td className="px-3 py-2 tabular-nums">{col.missingCount}</td>
                              <td className="px-3 py-2 tabular-nums">
                                {col.min !== undefined ? `${col.min} / ${col.max}` : '—'}
                              </td>
                              <td className="px-3 py-2 tabular-nums">
                                {col.mean !== undefined ? `${col.mean} / ${col.sum}` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {activeSpreadsheet.formulasSample.length > 0 && (
                      <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                        <div className="font-semibold text-slate-700 dark:text-slate-300">Detected Excel Formulas</div>
                        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {activeSpreadsheet.formulasSample.map((f, idx) => (
                            <div key={idx} className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                              <strong className="text-slate-800 dark:text-slate-200">{f.cell}:</strong> {f.formula} →{' '}
                              {f.value}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {subTab === 'compare' && (
              <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Side-by-Side Document Comparison
                </h3>
                {workspaceDocs.length < 2 ? (
                  <p className="text-xs text-slate-500">
                    Upload at least two documents in the current workspace to compare keywords, dates, page count, and structure.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <select
                        aria-label="Document A"
                        value={docAId || workspaceDocs[0]?.id}
                        onChange={(e) => setDocAId(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {workspaceDocs.map((d) => (
                          <option key={d.id} value={d.id}>
                            A: {d.name}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Document B"
                        value={docBId || workspaceDocs[1]?.id}
                        onChange={(e) => setDocBId(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {workspaceDocs.map((d) => (
                          <option key={d.id} value={d.id}>
                            B: {d.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleCompare}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                      >
                        Compare Selected Documents
                      </button>
                    </div>

                    {compareResult && (
                      <div className="space-y-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                        <div className="text-slate-700 dark:text-slate-300">
                          <strong>Structure:</strong> {compareResult.sizeAndPageComparison} ·{' '}
                          {compareResult.tableComparisonNote}
                        </div>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                            <div className="font-semibold">Shared Keywords</div>
                            <div className="mt-1 text-slate-600 dark:text-slate-400">
                              {compareResult.sharedKeywords.join(', ') || 'None'}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                            <div className="font-semibold">Unique to {compareResult.docAName}</div>
                            <div className="mt-1 text-slate-600 dark:text-slate-400">
                              {compareResult.uniqueToA.join(', ') || 'None'}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                            <div className="font-semibold">Unique to {compareResult.docBName}</div>
                            <div className="mt-1 text-slate-600 dark:text-slate-400">
                              {compareResult.uniqueToB.join(', ') || 'None'}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {subTab === 'generate' && (
              <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Create & Verify Document Files
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Generates real binary files on disk verified via magic-byte headers and SHA-256 checksums before exposing download links.
                  </p>
                </div>

                <form onSubmit={handleGenerateDocument} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      value={genTitle}
                      onChange={(e) => setGenTitle(e.target.value)}
                      placeholder="Document Title"
                      className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <select
                      aria-label="Output format"
                      value={genFormat}
                      onChange={(e) => setGenFormat(e.target.value as 'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx')}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="pdf">PDF Document (.pdf)</option>
                      <option value="docx">Word Document (.docx)</option>
                      <option value="xlsx">Excel Workbook (.xlsx)</option>
                      <option value="csv">CSV Sheet (.csv)</option>
                      <option value="pptx">PowerPoint Deck (.pptx)</option>
                    </select>
                  </div>
                  <textarea
                    rows={5}
                    value={genBody}
                    onChange={(e) => setGenBody(e.target.value)}
                    placeholder="Enter structured paragraphs (Heading: Content separated by blank lines)..."
                    className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={generating || !genTitle.trim() || !genBody.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    <span>{generating ? 'Building & Verifying...' : `Generate Verified ${genFormat.toUpperCase()}`}</span>
                  </button>
                </form>

                {generatedDocuments.length > 0 && (
                  <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Verified Exported Files ({generatedDocuments.length})
                    </div>
                    <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {generatedDocuments.map((art) => (
                        <div key={art.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-slate-900 dark:text-white">{art.fileName}</div>
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {art.format.toUpperCase()} · {art.sizeBytes} bytes · SHA256: {art.sha256.slice(0, 14)}… ·{' '}
                              {art.verified ? 'Verified' : 'Unverified'}
                            </div>
                          </div>
                          <a
                            href={art.downloadUrl}
                            download={art.fileName}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
