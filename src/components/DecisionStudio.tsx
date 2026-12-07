import React, { useState } from 'react';
import {
  Bot,
  Check,
  Scale,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DecisionAnalysisRecord } from '../engine/types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface DecisionStudioProps {
  decisions: DecisionAnalysisRecord[];
  onRefreshState: () => Promise<void>;
  onOpenAgentsTab: () => void;
}

export function DecisionStudio({
  decisions,
  onRefreshState,
  onOpenAgentsTab,
}: DecisionStudioProps) {
  const [question, setQuestion] = useState('');
  const [selectedId, setSelectedId] = useState<string>(decisions[0]?.id ?? '');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Outcome tracker form
  const [chosenOptionId, setChosenOptionId] = useState('');
  const [actualOutcome, setActualOutcome] = useState('');
  const [assumptionAccuracy, setAssumptionAccuracy] = useState<'accurate' | 'partially_accurate' | 'missed'>('accurate');
  const [lessonsLearned, setLessonsLearned] = useState('');

  const activeDecision = decisions.find((d) => d.id === selectedId) ?? decisions[0] ?? null;

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || analyzing) return;
    setAnalyzing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/decisions/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: question.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Decision analysis failed.');
      setSelectedId(data.id);
      setQuestion('');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleWeightChange = async (criterionId: string, weight: number) => {
    if (!activeDecision) return;
    const nextCriteria = activeDecision.criteria.map((c) =>
      c.id === criterionId ? { ...c, weight } : c
    );
    const res = await fetch(`/api/decisions/${activeDecision.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ criteria: nextCriteria }),
    });
    if (res.ok) await onRefreshState();
  };

  const handleSaveMemory = async () => {
    if (!activeDecision) return;
    const res = await fetch(`/api/decisions/${activeDecision.id}/save-memory`, { method: 'POST' });
    if (res.ok) {
      setNotice('Saved decision summary to Decision Memory.');
      await onRefreshState();
    }
  };

  const handleCreateAgentPlan = async () => {
    if (!activeDecision) return;
    setError(null);
    const res = await fetch(`/api/decisions/${activeDecision.id}/create-agent-plan`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not create agent plan.');
      return;
    }
    setNotice('Created confirmation-gated Agent execution plan from this decision.');
    await onRefreshState();
    onOpenAgentsTab();
  };

  const handleRecordOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDecision || !actualOutcome.trim()) return;
    const optId = chosenOptionId || activeDecision.recommendedOptionId || activeDecision.options[0]?.id;
    const res = await fetch(`/api/decisions/${activeDecision.id}/outcome`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chosenOptionId: optId,
        actualOutcome: actualOutcome.trim(),
        assumptionAccuracy,
        lessonsLearned: lessonsLearned.trim(),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(data.calibrationSummary);
      setActualOutcome('');
      setLessonsLearned('');
      await onRefreshState();
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/decisions/${id}`, { method: 'DELETE' });
    if (res.ok) {
      if (selectedId === id) setSelectedId('');
      await onRefreshState();
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Evidence-Based Decision Intelligence Lab V11
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Interactive multi-criteria decision matrix, Facts vs Assumptions separation, contradiction detection, Best/Expected/Worst scenarios, outcome tracking, and confirmation-gated Agent conversion.
          </p>
        </div>

        <form onSubmit={handleAnalyze} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row dark:border-slate-800 dark:bg-slate-900">
          <label htmlFor="decision-question" className="sr-only">
            Decision question
          </label>
          <input
            id="decision-question"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder='Describe a decision (e.g., "Should our Android app use Room local cache + Postgres sync vs Firebase Firestore?")'
            className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={!question.trim() || analyzing}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Scale className="h-3.5 w-3.5" />
            <span>{analyzing ? 'Evaluating Options...' : 'Analyze Decision'}</span>
          </button>
        </form>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Decision History Sidebar */}
          <aside className="space-y-3 lg:col-span-3">
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500">
              Decision Analyses ({decisions.length})
            </h3>
            {decisions.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                Submit a strategic, technical, financial, or career trade-off above to build an interactive decision matrix.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {decisions.map((d) => (
                  <div key={d.id} className={`flex items-start justify-between gap-2 p-3 ${activeDecision?.id === d.id ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''}`}>
                    <button type="button" onClick={() => setSelectedId(d.id)} className="min-w-0 flex-1 text-left">
                      <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">{d.title}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {d.options.length} options · {d.outcomes.length} outcome(s)
                      </div>
                    </button>
                    <button type="button" onClick={() => void handleDelete(d.id)} aria-label="Delete decision" className="text-slate-400 hover:text-red-600">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </aside>

          {/* Main Decision Workspace */}
          <div className="space-y-5 lg:col-span-9">
            {activeDecision && (
              <>
                {/* Summary Header + Actions */}
                <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {activeDecision.title}
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        <strong>Objective:</strong> {activeDecision.objective}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={Boolean(activeDecision.savedToMemoryId)}
                        onClick={() => void handleSaveMemory()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        {activeDecision.savedToMemoryId ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
                        <span>{activeDecision.savedToMemoryId ? 'Saved to Memory' : 'Save Decision'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCreateAgentPlan()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600"
                      >
                        <Bot className="h-3.5 w-3.5" />
                        <span>Convert to Agent Plan</span>
                      </button>
                    </div>
                  </div>

                  {activeDecision.contradictionFlags.length > 0 && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                      <strong>Contradiction / Constraint Alert:</strong> {activeDecision.contradictionFlags.join(' ')}
                    </div>
                  )}

                  {/* Interactive Criteria Priority Sliders */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                    <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Interactive Priority Weights (adjust sliders to recompute rankings live)
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
                      {activeDecision.criteria.map((c) => (
                        <label key={c.id} className="block text-xs">
                          <div className="flex justify-between font-medium">
                            <span className="truncate">{c.name}</span>
                            <span className="font-mono tabular-nums">{c.weight}/10</span>
                          </div>
                          <input
                            type="range"
                            min={1}
                            max={10}
                            value={c.weight}
                            onChange={(e) => void handleWeightChange(c.id, Number(e.target.value))}
                            className="mt-1 w-full"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Option Matrix */}
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2">Option</th>
                          <th className="px-3 py-2">Weighted Fit</th>
                          <th className="px-3 py-2">Estimated Cost</th>
                          <th className="px-3 py-2">Strengths & Limitations</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {[...activeDecision.options]
                          .sort((a, b) => (b.weightedScore ?? 0) - (a.weightedScore ?? 0))
                          .map((opt) => {
                            const isTop = opt.id === activeDecision.recommendedOptionId;
                            return (
                              <tr key={opt.id} className={isTop ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''}>
                                <td className="px-3 py-2.5 align-top">
                                  <div className="font-semibold text-slate-900 dark:text-white">
                                    {opt.name} {isTop ? ' (Top Ranked)' : ''}
                                  </div>
                                  <div className="mt-0.5 text-slate-600 dark:text-slate-400">{opt.description}</div>
                                </td>
                                <td className="px-3 py-2.5 align-top font-mono text-sm font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                                  {opt.weightedScore ?? 0}/100
                                </td>
                                <td className="px-3 py-2.5 align-top text-slate-700 dark:text-slate-300">
                                  {opt.estimatedCost}
                                </td>
                                <td className="px-3 py-2.5 align-top space-y-1">
                                  <div><strong className="text-emerald-700 dark:text-emerald-400">Pros:</strong> {opt.pros.join('; ')}</div>
                                  <div><strong className="text-amber-700 dark:text-amber-400">Cons:</strong> {opt.cons.join('; ')}</div>
                                  {opt.limitations.length > 0 && (
                                    <div className="text-slate-500"><strong>Limits:</strong> {opt.limitations.join('; ')}</div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Facts vs Assumptions vs Preferences vs Uncertainties */}
                <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="font-semibold text-emerald-700 dark:text-emerald-400">Verified Facts & Constraints</div>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-600 dark:text-slate-400">
                      {activeDecision.facts.map((f, i) => <li key={i}>{f}</li>)}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="font-semibold text-amber-700 dark:text-amber-400">Assumptions & Uncertainties</div>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-600 dark:text-slate-400">
                      {activeDecision.assumptions.map((a, i) => <li key={`a-${i}`}>[Assumption] {a}</li>)}
                      {activeDecision.uncertainties.map((u, i) => <li key={`u-${i}`}>[Uncertain] {u}</li>)}
                      {activeDecision.missingInformation.map((m, i) => <li key={`m-${i}`}>[Missing] {m}</li>)}
                    </ul>
                  </div>
                </section>

                {/* Scenarios */}
                <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {activeDecision.scenarios.map((sc) => (
                    <div key={sc.caseType} className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                      <div className="font-display font-semibold uppercase text-slate-800 dark:text-slate-200">
                        {sc.caseType} Case
                      </div>
                      <p className="mt-1.5 text-slate-700 dark:text-slate-300">{sc.summary}</p>
                      <div className="mt-2 text-[11px] text-slate-500">{sc.likelihoodNote}</div>
                    </div>
                  ))}
                </section>

                {/* Explanation + Outcome Calibration */}
                <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  {activeDecision.explanationMarkdown && (
                    <div>
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                        <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                        <span>Reasoning Trade-offs & Recommendation</span>
                      </div>
                      <MarkdownRenderer content={activeDecision.explanationMarkdown} />
                    </div>
                  )}

                  <form onSubmit={handleRecordOutcome} className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Outcome Tracker & Assumption Calibration
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        aria-label="Chosen option"
                        value={chosenOptionId || activeDecision.recommendedOptionId}
                        onChange={(e) => setChosenOptionId(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {activeDecision.options.map((o) => (
                          <option key={o.id} value={o.id}>{o.name}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Assumption accuracy"
                        value={assumptionAccuracy}
                        onChange={(e) => setAssumptionAccuracy(e.target.value as 'accurate' | 'partially_accurate' | 'missed')}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="accurate">Assumptions Held Accurate</option>
                        <option value="partially_accurate">Partially Accurate</option>
                        <option value="missed">Key Assumption Missed</option>
                      </select>
                      <input
                        type="text"
                        value={lessonsLearned}
                        onChange={(e) => setLessonsLearned(e.target.value)}
                        placeholder="Lesson learned (optional)"
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={actualOutcome}
                        onChange={(e) => setActualOutcome(e.target.value)}
                        placeholder="Record observed real-world outcome..."
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button
                        type="submit"
                        disabled={!actualOutcome.trim()}
                        className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-40 dark:bg-blue-600"
                      >
                        Log Outcome
                      </button>
                    </div>
                  </form>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
