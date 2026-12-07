import React, { useEffect, useState } from 'react';
import {
  Bug,
  CheckCircle2,
  Code2,
  FileCode2,
  FlaskConical,
  Layers,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import { CODING_WORKFLOW_STAGES } from '../engine/codingEngine';
import {
  AndroidAnalysisReport,
  ArchitectureSummary,
  CodeChangeRecord,
  CodeQualityFinding,
  CodingWorkflowStage,
  SecurityFinding,
  StackTraceAnalysis,
  SupportedCodeLanguage,
} from '../engine/types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface CodingStudioProps {
  codeChanges: CodeChangeRecord[];
  onRefreshState: () => Promise<void>;
}

interface SymbolInfo {
  kind: string;
  name: string;
  line: number;
  language?: SupportedCodeLanguage;
}

export function CodingStudio({ codeChanges, onRefreshState }: CodingStudioProps) {
  const [files, setFiles] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [fileLanguage, setFileLanguage] = useState<SupportedCodeLanguage>('typescript');
  const [fileContent, setFileContent] = useState<string>('');
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);
  const [findings, setFindings] = useState<SecurityFinding[]>([]);
  const [qualityFindings, setQualityFindings] = useState<CodeQualityFinding[]>([]);
  const [androidReport, setAndroidReport] = useState<AndroidAnalysisReport | null>(null);

  const [studioTab, setStudioTab] = useState<'assist' | 'architecture' | 'debugger'>('assist');
  const [workflowStage, setWorkflowStage] = useState<CodingWorkflowStage>('inspect');
  const [mode, setMode] = useState<'generate' | 'debug' | 'review' | 'app_builder'>('review');
  const [prompt, setPrompt] = useState('');
  const [loadingAssist, setLoadingAssist] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [proposedCode, setProposedCode] = useState<string>('');
  const [sandboxName, setSandboxName] = useState<string>('snippet.ts');

  const [archSummary, setArchSummary] = useState<ArchitectureSummary | null>(null);
  const [loadingArch, setLoadingArch] = useState(false);

  const [stackTraceInput, setStackTraceInput] = useState('');
  const [stackTraceResult, setStackTraceResult] = useState<StackTraceAnalysis | null>(null);

  const [verifyResult, setVerifyResult] = useState<{
    filePath: string;
    language: string;
    syntaxPassed: boolean;
    syntaxErrors: string[];
    securityCount: number;
    qualityCount: number;
  } | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/coding/files')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.files)) {
          setFiles(d.files);
          if (d.files.length > 0 && !selectedFile) {
            setSelectedFile(d.files[0]);
          }
        }
      })
      .catch(() => {});
  }, [selectedFile]);

  useEffect(() => {
    if (!selectedFile) return;
    setWorkflowStage('inspect');
    setVerifyResult(null);
    fetch(`/api/coding/file?path=${encodeURIComponent(selectedFile)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.content !== undefined) {
          setFileLanguage(d.language || 'other');
          setFileContent(d.content);
          setSymbols(Array.isArray(d.symbols) ? d.symbols : []);
          setFindings(Array.isArray(d.findings) ? d.findings : []);
          setQualityFindings(Array.isArray(d.qualityFindings) ? d.qualityFindings : []);
          setAndroidReport(d.androidReport ?? null);
          setSandboxName(selectedFile.split('/').pop() || 'snippet.ts');
        }
      })
      .catch(() => {});
  }, [selectedFile]);

  const handleRunAssist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || loadingAssist) return;
    setLoadingAssist(true);
    setWorkflowStage('plan');
    setError(null);
    setNotice(null);

    try {
      const res = await fetch('/api/coding/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          prompt: prompt.trim(),
          filePath: selectedFile || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Coding assistant request failed.');
      setWorkflowStage('generate');
      setExplanation(data.explanation || '');
      setProposedCode(data.proposedCode || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Coding assistant failed.');
    } finally {
      setLoadingAssist(false);
    }
  };

  const handleLoadArchitecture = async () => {
    setStudioTab('architecture');
    setLoadingArch(true);
    setError(null);
    try {
      const res = await fetch('/api/coding/architecture');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Architecture analysis failed.');
      setArchSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Architecture analysis failed.');
    } finally {
      setLoadingArch(false);
    }
  };

  const handleDebugTrace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stackTraceInput.trim()) return;
    setError(null);
    try {
      const res = await fetch('/api/coding/debug-trace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trace: stackTraceInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Stack trace parsing failed.');
      setStackTraceResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stack trace parsing failed.');
    }
  };

  const handleGenerateTests = async () => {
    if (!selectedFile) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/coding/generate-tests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: selectedFile }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Test scaffold generation failed.');
      setStudioTab('assist');
      setWorkflowStage('test');
      setSandboxName(data.testFileName);
      setProposedCode(data.testCode);
      setExplanation(
        `Generated unit test scaffold **${data.testFileName}** (${data.language}) targeting detected symbols in \`${selectedFile}\`.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test generation failed.');
    }
  };

  const handleVerifySyntax = async () => {
    if (!selectedFile) return;
    setError(null);
    try {
      const res = await fetch('/api/coding/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: selectedFile }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Syntax verification failed.');
      setWorkflowStage('verify');
      setVerifyResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Syntax verification failed.');
    }
  };

  const handleApplySandbox = async () => {
    if (!proposedCode.trim()) return;
    setError(null);
    const res = await fetch('/api/coding/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filePath: sandboxName || 'generated.ts',
        updatedContent: proposedCode,
        summary: `${mode} update for ${sandboxName}`,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Failed to save to sandbox.');
      return;
    }
    setWorkflowStage('report');
    setNotice(`Saved to ${data.filePath} with rollback checkpoint.`);
    await onRefreshState();
  };

  const handleRollback = async (id: string) => {
    const res = await fetch(`/api/coding/rollback/${id}`, { method: 'POST' });
    if (res.ok) {
      setNotice('Rolled back sandboxed file to previous content.');
      await onRefreshState();
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Multi-Language Coding Intelligence Studio
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Kotlin, Java, Python, JavaScript, TypeScript, C++, HTML, CSS &amp; SQL workspace inspector, quality scanner, stack trace root-cause parser, unit test generator, and sandboxed rollback.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStudioTab('assist')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                studioTab === 'assist'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Code &amp; Assist</span>
            </button>
            <button
              type="button"
              onClick={handleLoadArchitecture}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                studioTab === 'architecture'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Architecture Summary</span>
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('debugger')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                studioTab === 'debugger'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Bug className="h-3.5 w-3.5" />
              <span>Stack Trace Debugger</span>
            </button>
          </div>
        </div>

        {/* 9-Stage Coding Workflow Pipeline */}
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-[11px]">
            {CODING_WORKFLOW_STAGES.map((st) => {
              const active = st.id === workflowStage;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setWorkflowStage(st.id)}
                  className={`rounded-md px-2 py-1 font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        </div>

        {notice && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* File Explorer, Symbols, Quality & Android Checks */}
          <aside className="space-y-4 lg:col-span-4">
            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Workspace Files ({files.length})
              </h3>
              <div className="mt-2 max-h-60 space-y-1 overflow-y-auto">
                {files.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setSelectedFile(f)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                      selectedFile === f
                        ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                        : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{f}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Detected Symbols ({symbols.length})
              </h3>
              {symbols.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No top-level symbols detected.</p>
              ) : (
                <div className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs">
                  {symbols.map((sym, idx) => (
                    <div key={idx} className="flex items-center justify-between font-mono">
                      <span className="truncate text-slate-800 dark:text-slate-200">
                        <span className="text-slate-400">{sym.kind}</span> {sym.name}
                      </span>
                      <span className="tabular-nums text-slate-400">L{sym.line}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {qualityFindings.length > 0 && (
              <section className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
                <div className="font-semibold">Code Quality &amp; Performance ({qualityFindings.length})</div>
                <ul className="mt-1.5 space-y-1.5">
                  {qualityFindings.map((qf) => (
                    <li key={qf.id}>
                      <span className="font-mono text-[11px]">{qf.location}</span>: {qf.title} — {qf.suggestion}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {findings.length > 0 && (
              <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <div className="font-semibold">Security Checks ({findings.length})</div>
                <ul className="mt-1.5 space-y-1">
                  {findings.map((fd) => (
                    <li key={fd.id}>
                      {fd.location}: {fd.title}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {androidReport?.isAndroidFile && (
              <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                <div className="font-semibold">Android Static Analyzer ({androidReport.artifactType})</div>
                {androidReport.detectedFeatures.length > 0 && (
                  <div className="mt-1">Features: {androidReport.detectedFeatures.join(', ')}</div>
                )}
                {androidReport.permissionsFound.length > 0 && (
                  <div className="mt-1 font-mono text-[11px]">
                    Permissions: {androidReport.permissionsFound.join(', ')}
                  </div>
                )}
                {androidReport.recommendations.length > 0 && (
                  <ul className="mt-1 list-disc pl-4">
                    {androidReport.recommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-1.5 text-[11px] opacity-80">{androidReport.apkGenerationNote}</p>
              </section>
            )}
          </aside>

          {/* Main Workspace Area */}
          <div className="space-y-6 lg:col-span-8">
            {studioTab === 'architecture' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Repository Architecture &amp; Dependency Map
                </h3>
                {loadingArch ? (
                  <p className="mt-3 text-xs text-slate-500">Scanning project files and import graph...</p>
                ) : archSummary ? (
                  <div className="mt-4 space-y-4 text-xs">
                    <div className="flex flex-wrap gap-4 text-slate-600 dark:text-slate-300">
                      <span>
                        <strong className="text-slate-900 dark:text-white">{archSummary.totalFiles}</strong> source files
                      </span>
                      <span>
                        <strong className="text-slate-900 dark:text-white">{archSummary.edgeCount}</strong> import edges
                      </span>
                      <span>
                        Languages:{' '}
                        {Object.entries(archSummary.languages)
                          .map(([k, v]) => `${k} (${v})`)
                          .join(' · ')}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {archSummary.modules.map((m) => (
                        <div
                          key={m.area}
                          className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                        >
                          <div className="flex items-center justify-between font-mono font-semibold text-slate-900 dark:text-white">
                            <span>{m.area}</span>
                            <span className="tabular-nums text-slate-500">{m.fileCount} files</span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {m.sampleFiles.join(', ')}
                          </div>
                        </div>
                      ))}
                    </div>
                    {archSummary.topDependencies.length > 0 && (
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">Key Packages: </span>
                        <span className="font-mono text-slate-600 dark:text-slate-400">
                          {archSummary.topDependencies.join(', ')}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">Click Architecture Summary above to inspect modules.</p>
                )}
              </section>
            )}

            {studioTab === 'debugger' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Multi-Runtime Stack Trace &amp; Root-Cause Analyzer
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Paste Node/TypeScript, JVM/Kotlin, or Python tracebacks to extract frames and actionable remediation steps.
                </p>
                <form onSubmit={handleDebugTrace} className="mt-3 space-y-3">
                  <textarea
                    rows={5}
                    value={stackTraceInput}
                    onChange={(e) => setStackTraceInput(e.target.value)}
                    placeholder="Paste TypeError, NullPointerException, or Python Traceback..."
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={!stackTraceInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    <Bug className="h-3.5 w-3.5" />
                    <span>Analyze Stack Trace</span>
                  </button>
                </form>

                {stackTraceResult && (
                  <div className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      [{stackTraceResult.runtime}] {stackTraceResult.errorType}: {stackTraceResult.message}
                    </div>
                    <div className="text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">Root-Cause Hint:</span> {stackTraceResult.rootCauseHint}
                    </div>
                    {stackTraceResult.suggestedFixSteps.length > 0 && (
                      <ul className="list-disc space-y-1 pl-4 text-slate-600 dark:text-slate-400">
                        {stackTraceResult.suggestedFixSteps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    )}
                    {stackTraceResult.frames.length > 0 && (
                      <div className="mt-2 space-y-1 font-mono text-[11px] text-slate-500">
                        {stackTraceResult.frames.map((fr, idx) => (
                          <div key={idx}>{fr.raw}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {studioTab === 'assist' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <Code2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>{selectedFile || 'Select a file'}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {fileLanguage}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!selectedFile}
                      onClick={handleGenerateTests}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <FlaskConical className="h-3.5 w-3.5" />
                      <span>Generate Tests</span>
                    </button>
                    <button
                      type="button"
                      disabled={!selectedFile}
                      onClick={handleVerifySyntax}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Verify Syntax</span>
                    </button>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
                      {(['review', 'debug', 'generate', 'app_builder'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMode(m)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                            mode === m
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {m.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {verifyResult && (
                  <div
                    className={`mt-3 rounded-lg border px-3.5 py-2.5 text-xs ${
                      verifyResult.syntaxPassed
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                        : 'border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200'
                    }`}
                  >
                    <span className="font-semibold">
                      Verification ({verifyResult.language}):{' '}
                      {verifyResult.syntaxPassed ? 'Syntax Clean' : 'Syntax Diagnostics Found'}
                    </span>{' '}
                    · {verifyResult.securityCount} security, {verifyResult.qualityCount} quality finding(s).
                    {verifyResult.syntaxErrors.length > 0 && (
                      <div className="mt-1 font-mono text-[11px]">
                        {verifyResult.syntaxErrors.join(' | ')}
                      </div>
                    )}
                  </div>
                )}

                <pre className="mt-3 max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {fileContent.slice(0, 8000)}
                </pre>

                <form onSubmit={handleRunAssist} className="mt-4 space-y-2.5">
                  <label htmlFor="coding-prompt" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Coding Instruction ({mode.replace('_', ' ')})
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="coding-prompt"
                      type="text"
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="e.g., Review error handling, build a Kotlin Compose screen, or write SQL schema..."
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={!prompt.trim() || loadingAssist}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{loadingAssist ? 'Analyzing...' : 'Run Assistant'}</span>
                    </button>
                  </div>
                </form>

                {explanation && (
                  <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <MarkdownRenderer content={explanation} />
                    {proposedCode && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Proposed Code (Editable before Sandbox Save)
                          </span>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={sandboxName}
                              onChange={(e) => setSandboxName(e.target.value)}
                              aria-label="Sandbox filename"
                              className="w-40 rounded-lg border border-slate-300 px-2.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={handleApplySandbox}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                            >
                              <Save className="h-3.5 w-3.5" />
                              <span>Save to Sandbox</span>
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={8}
                          value={proposedCode}
                          onChange={(e) => setProposedCode(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Sandbox Change History & Rollback */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Sandboxed File Changes &amp; Rollback ({codeChanges.length})
              </h3>
              {codeChanges.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  No sandbox writes applied yet. Saved outputs stay safely inside .omegax-workspace/.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                  {codeChanges.map((chg) => (
                    <div key={chg.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <div>
                        <div className="font-mono font-medium text-slate-900 dark:text-white">
                          {chg.filePath}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {chg.summary} · {new Date(chg.appliedAt).toLocaleTimeString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRollback(chg.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Rollback</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

