import React, { useRef, useState } from 'react';
import { BookmarkPlus, Check, Download, ExternalLink, Globe, Search, ShieldCheck, Square } from 'lucide-react';
import { PermissionSettings, ResearchMode, ResearchRecord } from '../engine/types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ResearchPanelProps {
  permissions: PermissionSettings;
  researchHistory: ResearchRecord[];
  onRefreshState: () => Promise<void>;
}

const MODES: Array<{ id: 'auto' | ResearchMode; label: string }> = [
  { id: 'auto', label: 'Auto Mode' },
  { id: 'quick', label: 'Quick Fact' },
  { id: 'standard', label: 'Standard' },
  { id: 'deep', label: 'Deep Synthesis' },
  { id: 'academic', label: 'Academic' },
  { id: 'technology', label: 'Technology' },
  { id: 'news', label: 'News Verification' },
  { id: 'comparative', label: 'Comparative' },
];

export function ResearchPanel({
  permissions,
  researchHistory,
  onRefreshState,
}: ResearchPanelProps) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'auto' | ResearchMode>('auto');
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || loading) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/research/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: query.trim(), mode }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Deep research request failed');
      setQuery('');
      await onRefreshState();
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setError('Research request cancelled by user.');
      } else {
        setError(err instanceof Error ? err.message : 'Research request failed');
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleSaveToMemory = async (record: ResearchRecord) => {
    setSavingId(record.id);
    setError(null);
    try {
      const res = await fetch(`/api/research/${record.id}/save-memory`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save research summary to memory');
      setSavedIds((prev) => ({ ...prev, [record.id]: true }));
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save research summary');
    } finally {
      setSavingId(null);
    }
  };

  const handleExportMarkdown = (record: ResearchRecord) => {
    const md = [
      `# OMEGAX Deep Research Brief`,
      `Query: ${record.query}`,
      `Mode: ${record.mode}`,
      `Generated: ${record.createdAt}`,
      ``,
      `## Sub-Queries`,
      ...record.subQueries.map((s) => `- ${s}`),
      ``,
      record.report,
      ``,
      `## Source Verification`,
      ...record.sources.map(
        (s) => `- [${s.title}](${s.url}) (${s.tier}, score ${s.authorityScore}/100 — ${s.notes})`
      ),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omegax-research-${record.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Deep Web Research Intelligence
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Multi-query decomposition, parallel Google Search grounding, source authority scoring, and primary vs. syndicated verification.
          </p>
        </div>

        {!permissions.webSearchGrounding && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
            Web Search Grounding is currently disabled in Security & Audit. Enable it there to execute live multi-source research.
          </div>
        )}

        <form onSubmit={handleResearch} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-1.5">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === m.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <label htmlFor="research-query" className="sr-only">
              Research query
            </label>
            <input
              id="research-query"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask a complex question, compare technologies, or verify news claims..."
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            {loading ? (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                <Square className="h-4 w-4" />
                <span>Cancel</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!query.trim() || !permissions.webSearchGrounding}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Search className="h-4 w-4" />
                <span>Run Deep Research</span>
              </button>
            )}
          </div>

          {loading && (
            <div className="text-xs text-slate-600 dark:text-slate-400">
              Decomposing research question into parallel sub-queries, checking grounded citations, and scoring source authority...
            </div>
          )}
        </form>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        {researchHistory.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
            <Globe className="mx-auto h-7 w-7 text-slate-400" />
            <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-white">
              No deep research briefs generated yet
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Select a research mode and run a query to decompose sub-questions, rank source quality, and export cited briefs.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {researchHistory.map((item) => (
              <section
                key={item.id}
                className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      {item.query}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="capitalize font-medium text-slate-700 dark:text-slate-300">
                        {item.mode} mode
                      </span>
                      <span aria-hidden="true">·</span>
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{item.selfCheck.overallStatus}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{item.sources.length} sources</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{item.latencyMs}ms</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{item.tokensUsed} tok</span>
                      {item.cachedHit && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-blue-700 dark:text-blue-400">Cached Hit</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingId === item.id || savedIds[item.id] || !permissions.memoryEnabled}
                      onClick={() => handleSaveToMemory(item)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50/70 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 whitespace-nowrap shrink-0"
                    >
                      {savedIds[item.id] ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <BookmarkPlus className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {savedIds[item.id]
                          ? 'Saved to Memory'
                          : savingId === item.id
                            ? 'Saving...'
                            : 'Save Summary to Memory'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportMarkdown(item)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export MD</span>
                    </button>
                  </div>
                </div>

                {item.outdatedWarning && (
                  <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    <span className="font-semibold">Freshness Check: </span>
                    {item.outdatedWarning}
                  </div>
                )}

                {item.informationGaps && item.informationGaps.length > 0 && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Identified Information Gaps ({item.informationGaps.length})
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600 dark:text-slate-400">
                      {item.informationGaps.map((gap, i) => (
                        <li key={i}>{gap}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {item.subQueries.length > 0 && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Parallel Sub-Queries ({item.subQueries.length})
                    </div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-400">
                      {item.subQueries.map((sq, i) => (
                        <li key={i}>{sq}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {item.conflictingClaims && item.conflictingClaims.length > 0 && (
                  <div className="mt-3 rounded-lg border border-amber-300/80 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    <div className="font-semibold">Conflicting Evidence Highlighted</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {item.conflictingClaims.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-4">
                  <MarkdownRenderer content={item.report} />
                </div>

                {item.sources.length > 0 && (
                  <div className="mt-5 overflow-x-auto border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Source Quality, Freshness &amp; Independent Corroboration
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="py-2 pr-3">Source</th>
                          <th className="py-2 px-3">Tier</th>
                          <th className="py-2 px-3">Year / Freshness</th>
                          <th className="py-2 px-3 text-right">Authority</th>
                          <th className="py-2 pl-3">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {item.sources.map((src, sIdx) => (
                          <tr key={sIdx}>
                            <td className="py-2 pr-3">
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                              >
                                <span className="max-w-xs truncate">{src.title}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                              <div className="text-[11px] text-slate-400">{src.domain}</div>
                            </td>
                            <td className="py-2 px-3 capitalize font-medium text-slate-700 dark:text-slate-300">
                              {src.tier}
                            </td>
                            <td className="py-2 px-3 capitalize text-slate-600 dark:text-slate-400">
                              {src.publishedYear ? `${src.publishedYear} · ` : ''}
                              {src.freshness ?? 'unknown'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {src.authorityScore}/100
                            </td>
                            <td className="py-2 pl-3 text-slate-600 dark:text-slate-400">{src.notes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
