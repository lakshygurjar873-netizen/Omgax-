import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  PackageCheck,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  AuditLogEntry,
  DependencyRiskFinding,
  PermissionSettings,
  SecurityBackupManifest,
  SecurityScanReport,
  SecurityThreatEvent,
} from '../engine/types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface SecurityAuditPanelProps {
  permissions: PermissionSettings;
  auditLogs: AuditLogEntry[];
  securityScans: SecurityScanReport[];
  securityThreats?: SecurityThreatEvent[];
  securityBackups?: SecurityBackupManifest[];
  onUpdatePermissions: (patch: Partial<PermissionSettings>) => Promise<void>;
  onRefreshState: () => Promise<void>;
}

const PERMISSION_ITEMS: Array<{
  key: keyof PermissionSettings;
  title: string;
  description: string;
}> = [
  {
    key: 'memoryEnabled',
    title: 'Memory Recall & Indexing',
    description: 'Enable retrieval of stored approved memories during chats and voice sessions.',
  },
  {
    key: 'webSearchGrounding',
    title: 'Web Search Grounding',
    description: 'Allow OMEGAX to query live web citations via Google Search grounding for factual verification.',
  },
  {
    key: 'documentAnalysis',
    title: 'Document & Image Analysis',
    description: 'Permit multimodal analysis of uploaded PDF, Office, spreadsheet, text, and image files.',
  },
  {
    key: 'visionAnalysis',
    title: 'Computer Vision & Camera Studio',
    description: 'Permit multimodal visual inspection, object bounding boxes, and OCR analysis.',
  },
  {
    key: 'creativeGeneration',
    title: 'AI Creative Studio',
    description: 'Permit AI storyboard, image, video, music, and narration synthesis workflows.',
  },
  {
    key: 'voiceTranscription',
    title: 'Microphone Voice Transcription',
    description: 'Allow audio recording and transcription via Gemini Speech-to-Text.',
  },
  {
    key: 'textToSpeech',
    title: 'Voice Output (Text-to-Speech)',
    description: 'Permit audio narration of assistant responses via Gemini TTS.',
  },
  {
    key: 'agentExecution',
    title: 'Autonomous Agent Execution',
    description: 'Allow multi-step agent task planning and tool execution (sensitive writes still require approval).',
  },
  {
    key: 'computerUse',
    title: 'Autonomous Computer & Browser Use',
    description: 'Allow headless Chromium UI automation, screen analysis, and sandboxed .omegax-workspace/ file actions (high-risk steps require confirmation).',
  },
  {
    key: 'memoryAutoSuggest',
    title: 'Memory Suggestion Prompts',
    description: 'Allow OMEGAX to highlight durable facts for user-approved storage (never auto-saves silently).',
  },
  {
    key: 'requireConfirmForDestructiveMemory',
    title: 'Confirm Destructive Memory Actions',
    description: 'Require explicit confirmation dialog before permanently deleting stored memories.',
  },
];

export function SecurityAuditPanel({
  permissions,
  auditLogs,
  securityScans,
  securityThreats = [],
  securityBackups = [],
  onUpdatePermissions,
  onRefreshState,
}: SecurityAuditPanelProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | AuditLogEntry['status']>('all');
  const [scanning, setScanning] = useState(false);
  const [analystPrompt, setAnalystPrompt] = useState('');
  const [analystAnswer, setAnalystAnswer] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [deps, setDeps] = useState<DependencyRiskFinding[] | null>(null);
  const [firewallInput, setFirewallInput] = useState('');
  const [firewallResult, setFirewallResult] = useState<{
    safe: boolean;
    flaggedPatterns: string[];
    sanitizedText: string;
  } | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const latestScan = securityScans[0];

  const filteredLogs = useMemo(() => {
    if (statusFilter === 'all') return auditLogs;
    return auditLogs.filter((l) => l.status === statusFilter);
  }, [auditLogs, statusFilter]);

  const handleRunScan = async () => {
    setScanning(true);
    setScanError(null);
    try {
      const res = await fetch('/api/security/scan', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Security scan failed');
      await onRefreshState();
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Security scan failed');
    } finally {
      setScanning(false);
    }
  };

  const handleLoadDeps = async () => {
    setScanError(null);
    const res = await fetch('/api/security/deps');
    const data = await res.json();
    if (res.ok) setDeps(data.dependencies);
    else setScanError(data.error || 'Dependency audit failed.');
  };

  const handleCheckPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firewallInput.trim()) return;
    const res = await fetch('/api/security/check-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: firewallInput }),
    });
    const data = await res.json();
    if (res.ok) {
      setFirewallResult(data);
      await onRefreshState();
    }
  };

  const handleCreateBackup = async () => {
    setBackupNotice(null);
    const res = await fetch('/api/security/backup', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setBackupNotice(`Signed backup created: ${data.manifest.fileName} (SHA256: ${data.manifest.sha256.slice(0, 14)}…)`);
      await onRefreshState();
    }
  };

  const handleVerifyBackup = async (backupId: string) => {
    setBackupNotice(null);
    const res = await fetch('/api/security/verify-backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ backupId }),
    });
    const data = await res.json();
    if (res.ok) {
      setBackupNotice(
        data.valid
          ? `Verified intact (${data.hmacVerified ? 'SHA-256 + HMAC match' : 'SHA-256 match'})`
          : `Verification failed: ${data.reason}`
      );
    }
  };

  const handleAskAnalyst = async (questionText: string) => {
    if (!questionText.trim() || analyzing) return;
    setAnalyzing(true);
    setScanError(null);
    try {
      const res = await fetch('/api/security/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: questionText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Security analysis failed');
      setAnalystAnswer(data.answer);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Security analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Security Intelligence, Defense & Audit V10
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Code & Android manifest/Gradle audit, dependency hygiene, prompt-injection firewall, signed backups, threat telemetry, and permission governance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadDeps}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <PackageCheck className="h-4 w-4" />
              <span>Audit Dependencies</span>
            </button>
            <button
              type="button"
              onClick={handleRunScan}
              disabled={scanning}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{scanning ? 'Scanning Workspace...' : 'Run Workspace Scan'}</span>
            </button>
          </div>
        </div>

        {scanError && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {scanError}
          </div>
        )}

        {/* Latest Workspace Security Scan */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Workspace Defensive Posture Scan
            </h3>
            {latestScan && (
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {latestScan.filesScanned} files scanned · {new Date(latestScan.scannedAt).toLocaleString()}
              </div>
            )}
          </div>

          {!latestScan ? (
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
              Click &quot;Run Workspace Scan&quot; to inspect source files, Android manifests/Gradle configs, dependency pins, key isolation, and encrypted vault coverage.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                {latestScan.findings.some((f) => f.severity === 'high') ? (
                  <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>{latestScan.postureSummary}</span>
              </div>

              {latestScan.findings.length > 0 && (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {latestScan.findings.map((f) => (
                    <div key={f.id} className="p-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-semibold uppercase ${
                            f.severity === 'high'
                              ? 'text-red-600 dark:text-red-400'
                              : f.severity === 'medium'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {f.severity}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-900 dark:text-white">{f.title}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-500">{f.location}</span>
                      </div>
                      <div className="mt-1 text-slate-600 dark:text-slate-400">Remediation: {f.remediation}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {deps && (
            <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Package Supply-Chain Hygiene ({deps.length} packages checked,{' '}
                {deps.filter((d) => d.risk === 'high' || d.risk === 'medium').length} flagged)
              </div>
              <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                {deps.slice(0, 18).map((d) => (
                  <div
                    key={d.packageName}
                    className="rounded border border-slate-200 px-2.5 py-1.5 text-[11px] dark:border-slate-800"
                  >
                    <span className="font-mono font-semibold">{d.packageName}</span>{' '}
                    <span className="text-slate-500">{d.versionSpec}</span>{' '}
                    <span className={d.risk === 'info' ? 'text-emerald-600' : 'text-amber-600'}>({d.risk})</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AI Security Analyst */}
          <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Defensive Security Analyst
              </span>
              <button
                type="button"
                onClick={() =>
                  handleAskAnalyst('Review our current workspace scan findings and recommend top defensive hardening steps.')
                }
                className="rounded border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Review Posture
              </button>
              <button
                type="button"
                onClick={() =>
                  handleAskAnalyst('Verify API key isolation and memory encryption posture in this system.')
                }
                className="rounded border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Verify Key Isolation
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskAnalyst(analystPrompt);
              }}
              className="mt-2.5 flex gap-2"
            >
              <input
                type="text"
                value={analystPrompt}
                onChange={(e) => setAnalystPrompt(e.target.value)}
                placeholder="Ask a defensive security architecture or vulnerability hardening question..."
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                disabled={!analystPrompt.trim() || analyzing}
                className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                {analyzing ? 'Analyzing...' : 'Ask Analyst'}
              </button>
            </form>
            {analystAnswer && (
              <div className="mt-3 rounded-lg bg-slate-50 p-4 dark:bg-slate-950/60">
                <MarkdownRenderer content={analystAnswer} />
              </div>
            )}
          </div>
        </section>

        {/* Signed Backups + Prompt Injection Firewall */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Signed Cryptographic Backups
              </h3>
              <button
                type="button"
                onClick={handleCreateBackup}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>Create Backup</span>
              </button>
            </div>
            {backupNotice && (
              <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                {backupNotice}
              </div>
            )}
            {securityBackups.length === 0 ? (
              <p className="text-xs text-slate-500">
                Export SHA-256 + HMAC signed backups of memories, decisions, and policies to verify integrity before restoring.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {securityBackups.slice(0, 4).map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 p-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="truncate font-mono font-medium">{b.fileName}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {b.itemCount} items · {b.encryptedMemoryCount} encrypted · {b.sha256.slice(0, 10)}…
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleVerifyBackup(b.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Verify</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Prompt-Injection Firewall Tester
            </h3>
            <form onSubmit={handleCheckPrompt} className="flex gap-2">
              <input
                type="text"
                value={firewallInput}
                onChange={(e) => setFirewallInput(e.target.value)}
                placeholder="Test untrusted text for injection or exfiltration patterns..."
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={!firewallInput.trim()}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40 dark:bg-blue-600"
              >
                Inspect
              </button>
            </form>
            {firewallResult && (
              <div
                className={`rounded-lg p-3 text-xs ${
                  firewallResult.safe
                    ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : 'bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-200'
                }`}
              >
                <div className="font-semibold">
                  {firewallResult.safe
                    ? 'Clean: No prompt-injection markers detected.'
                    : `Blocked Patterns: ${firewallResult.flaggedPatterns.join(', ')}`}
                </div>
                {!firewallResult.safe && (
                  <div className="mt-1 font-mono text-[11px]">Sanitized: {firewallResult.sanitizedText}</div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Permission Matrix */}
        <section className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {PERMISSION_ITEMS.map((item) => {
            const enabled = permissions[item.key] ?? true;
            return (
              <div key={item.key} className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">{item.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{item.description}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={item.title}
                  onClick={() => onUpdatePermissions({ [item.key]: !enabled })}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    enabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </section>

        {/* Security Threat Telemetry Feed */}
        {securityThreats.length > 0 && (
          <section className="overflow-hidden rounded-xl border border-amber-300 bg-white dark:border-amber-800/60 dark:bg-slate-900">
            <div className="border-b border-amber-200 bg-amber-50/70 px-5 py-3 dark:border-amber-800/60 dark:bg-amber-950/30">
              <h3 className="font-display text-sm font-semibold text-amber-950 dark:text-amber-200">
                Security Threat & Block Telemetry ({securityThreats.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {securityThreats.slice(0, 12).map((t) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                  <div>
                    <span className="font-mono font-semibold uppercase text-red-600 dark:text-red-400">
                      [{t.category}]
                    </span>{' '}
                    <span className="text-slate-800 dark:text-slate-200">{t.detail}</span>
                  </div>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {t.source} · {new Date(t.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Auditable Action History */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Auditable Action History ({filteredLogs.length})
            </h3>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
              {(['all', 'allowed', 'fallback', 'blocked', 'error'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === s
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Detail</th>
                  <th className="px-5 py-3 text-right">Latency / Tokens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="whitespace-nowrap px-5 py-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-800 dark:text-slate-200">
                      {log.action}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`font-medium capitalize ${
                          log.status === 'allowed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : log.status === 'fallback'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{log.detail}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {log.latencyMs ? `${log.latencyMs}ms` : '—'}
                      {log.tokensUsed ? ` · ${log.tokensUsed} tok` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
