import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Layers,
  Lock,
  RefreshCw,
  Shield,
  Sliders,
  Unlock,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import {
  MemoryCategory,
  MemoryLayer,
  OmegaxPersistentState,
  PermissionSettings,
  RouterConfig,
  VoicePreset,
} from '../engine/types';
import { AgentStudio } from './AgentStudio';
import { ArchitecturePanel } from './ArchitecturePanel';
import { CodingStudio } from './CodingStudio';
import { ComputerUseStudio } from './ComputerUseStudio';
import { CreativeStudio } from './CreativeStudio';
import { DecisionStudio } from './DecisionStudio';
import { DocumentHub } from './DocumentHub';
import { EducationTutorPanel } from './EducationTutorPanel';
import { MarketIntelligencePanel } from './MarketIntelligencePanel';
import { MemoryVault } from './MemoryVault';
import { ModelRouterPanel } from './ModelRouterPanel';
import { ResearchPanel } from './ResearchPanel';
import { SecurityAuditPanel } from './SecurityAuditPanel';
import { VisionStudio } from './VisionStudio';
import { VoiceStudio } from './VoiceStudio';

interface AuditModuleResult {
  id: string;
  name: string;
  status: 'healthy' | 'degraded' | 'unavailable';
  detail: string;
}

interface DiagnosticsAuditResponse {
  checkedAt: string;
  hasGeminiKey: boolean;
  summary: {
    total: number;
    healthy: number;
    degraded: number;
    unavailable: number;
    activeTasks: number;
  };
  modules: AuditModuleResult[];
}

interface DiagnosticsModelsResponse {
  checkedAt: string;
  hasGeminiKey: boolean;
  v1Count: number;
  v1betaCount: number;
  transcriptionCandidates: Array<{ model: string; apiVersion: 'v1' | 'v1beta'; reason: string }>;
}

interface ProtectedSettingsViewProps {
  state: OmegaxPersistentState & { hasApiKey: boolean };
  onBackToChat: () => void;
  onCreateSession: () => Promise<void>;
  onCreateMemory: (payload: {
    category: MemoryCategory;
    layer?: MemoryLayer;
    projectId?: string;
    title: string;
    content: string;
    tags?: string[];
    importance?: 1 | 2 | 3 | 4 | 5;
  }) => Promise<void>;
  onUpdateMemory: (
    id: string,
    patch: { title?: string; content?: string; reason?: string; approved?: boolean }
  ) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onUpdateRouterConfig: (patch: Partial<RouterConfig>) => Promise<void>;
  onResetHealth: () => Promise<void>;
  onUpdatePermissions: (patch: Partial<PermissionSettings>) => Promise<void>;
  onRefreshState: () => Promise<void>;
}

type ProtectedTab = 'audit' | 'router' | 'security' | 'architecture' | 'vaults';
type InternalVaultId =
  | 'memory'
  | 'documents'
  | 'research'
  | 'voice'
  | 'vision'
  | 'decision'
  | 'creative'
  | 'computer'
  | 'agents'
  | 'coding'
  | 'education'
  | 'market';

const PASSCODE_STORAGE_KEY = 'omegax_protected_settings_hash';

async function hashPasscode(pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(`omegax-v14::${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const VOICE_PRESETS: VoicePreset[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

export function ProtectedSettingsView({
  state,
  onBackToChat,
  onCreateSession,
  onCreateMemory,
  onUpdateMemory,
  onDeleteMemory,
  onUpdateRouterConfig,
  onResetHealth,
  onUpdatePermissions,
  onRefreshState,
}: ProtectedSettingsViewProps) {
  const [hasStoredPin, setHasStoredPin] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.localStorage.getItem(PASSCODE_STORAGE_KEY));
  });
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [protectedTab, setProtectedTab] = useState<ProtectedTab>('audit');
  const [internalVault, setInternalVault] = useState<InternalVaultId>('memory');
  const [auditReport, setAuditReport] = useState<DiagnosticsAuditResponse | null>(null);
  const [modelCatalog, setModelCatalog] = useState<DiagnosticsModelsResponse | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [voiceSaving, setVoiceSaving] = useState(false);

  const runReliabilityAudit = useCallback(async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const [auditRes, modelsRes] = await Promise.all([
        fetch('/api/diagnostics/audit'),
        fetch('/api/diagnostics/models'),
      ]);
      const auditData = await auditRes.json();
      if (!auditRes.ok) throw new Error(auditData.error || 'Diagnostics audit failed.');
      setAuditReport(auditData as DiagnosticsAuditResponse);
      if (modelsRes.ok) {
        const modelsData = await modelsRes.json();
        setModelCatalog(modelsData as DiagnosticsModelsResponse);
      }
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to run audit.');
    } finally {
      setAuditLoading(false);
    }
  }, []);

  useEffect(() => {
    if (unlocked && protectedTab === 'audit' && !auditReport && !auditLoading) {
      void runReliabilityAudit();
    }
  }, [unlocked, protectedTab, auditReport, auditLoading, runReliabilityAudit]);

  const handleSetOrVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    const trimmed = pinInput.trim();
    if (trimmed.length < 4) {
      setPinError('Passcode must be at least 4 characters.');
      return;
    }

    if (!hasStoredPin) {
      if (trimmed !== confirmPinInput.trim()) {
        setPinError('Passcodes do not match.');
        return;
      }
      const hashed = await hashPasscode(trimmed);
      window.localStorage.setItem(PASSCODE_STORAGE_KEY, hashed);
      setHasStoredPin(true);
      setUnlocked(true);
      setPinInput('');
      setConfirmPinInput('');
      return;
    }

    const expected = window.localStorage.getItem(PASSCODE_STORAGE_KEY);
    const actual = await hashPasscode(trimmed);
    if (actual !== expected) {
      setPinError('Incorrect passcode.');
      return;
    }
    setUnlocked(true);
    setPinInput('');
  };

  const handleResetPasscode = () => {
    window.localStorage.removeItem(PASSCODE_STORAGE_KEY);
    setHasStoredPin(false);
    setUnlocked(false);
    setPinInput('');
    setConfirmPinInput('');
    setPinError(null);
  };

  const handleVoicePresetChange = async (voice: VoicePreset) => {
    setVoiceSaving(true);
    try {
      await fetch('/api/voice/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice }),
      });
      await onRefreshState();
    } finally {
      setVoiceSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#09090B] px-4 py-6 text-[#F4F4F5] sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Settings Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#27272A] pb-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F4F4F5]">
              Settings &amp; Protected Governance
            </h1>
            <p className="mt-1 text-sm text-[#A1A1AA]">
              Manage conversation preferences, privacy permissions, and protected system diagnostics.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToChat}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#111318] px-3.5 py-2 text-xs font-medium text-[#E4E4E7] hover:border-[#3F3F46] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Chat</span>
          </button>
        </div>

        {/* General Preferences (Always Accessible) */}
        <section className="rounded-xl border border-[#27272A] bg-[#111318] p-5">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#3B82F6]" />
            <h2 className="font-display text-base font-semibold text-[#F4F4F5]">
              General Preferences
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-[#27272A] bg-[#09090B] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Privacy &amp; Intelligence Controls
              </div>
              {[
                { key: 'memoryEnabled' as const, label: 'Personal Memory Recall' },
                { key: 'memoryAutoSuggest' as const, label: 'Suggest Saving Key Facts' },
                { key: 'webSearchGrounding' as const, label: 'Automatic Web Verification' },
                { key: 'documentAnalysis' as const, label: 'Document & Image Understanding' },
                { key: 'voiceTranscription' as const, label: 'Voice Microphone Input' },
                { key: 'textToSpeech' as const, label: 'Spoken Audio Playback' },
              ].map((item) => {
                const enabled = Boolean(state.permissions[item.key]);
                return (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-[#E4E4E7]"
                  >
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => void onUpdatePermissions({ [item.key]: e.target.checked })}
                      className="h-4 w-4 rounded border-[#3F3F46] bg-[#18181B] accent-[#2563EB]"
                    />
                  </label>
                );
              })}
            </div>

            <div className="space-y-3 rounded-lg border border-[#27272A] bg-[#09090B] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Voice Output Preset
              </div>
              <p className="text-xs text-[#A1A1AA]">
                Choose the voice used when clicking Listen on assistant replies.
              </p>
              <div className="flex flex-wrap gap-2">
                {VOICE_PRESETS.map((preset) => {
                  const active = (state.voicePreferences?.voice ?? 'Kore') === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      disabled={voiceSaving}
                      onClick={() => void handleVoicePresetChange(preset)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-[#3B82F6] bg-[#2563EB] text-white'
                          : 'border-[#27272A] bg-[#111318] text-[#D4D4D8] hover:border-[#3F3F46]'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Protected Advanced Governance & Diagnostics Gate */}
        <section className="rounded-xl border border-[#27272A] bg-[#111318] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {unlocked ? (
                <Unlock className="h-4 w-4 text-[#3B82F6]" />
              ) : (
                <Lock className="h-4 w-4 text-[#A1A1AA]" />
              )}
              <div>
                <h2 className="font-display text-base font-semibold text-[#F4F4F5]">
                  Protected Advanced Console
                </h2>
                <p className="text-xs text-[#A1A1AA]">
                  Live module reliability audit, multi-model routing, security logs, and internal studio vaults.
                </p>
              </div>
            </div>

            {unlocked && (
              <button
                type="button"
                onClick={() => setUnlocked(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#09090B] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] hover:border-[#3F3F46] hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Lock Console</span>
              </button>
            )}
          </div>

          {!unlocked ? (
            <form onSubmit={handleSetOrVerifyPin} className="mt-5 max-w-md space-y-3 rounded-lg border border-[#27272A] bg-[#09090B] p-4">
              <div className="text-sm font-medium text-[#F4F4F5]">
                {hasStoredPin ? 'Enter your Settings Passcode to unlock' : 'Create a Passcode to protect Advanced Diagnostics'}
              </div>
              <div>
                <label htmlFor="settings-pin" className="block text-xs text-[#A1A1AA]">
                  Passcode
                </label>
                <input
                  id="settings-pin"
                  type="password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Enter at least 4 characters..."
                  className="mt-1 w-full rounded-lg border border-[#27272A] bg-[#111318] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#3B82F6] focus:outline-none"
                />
              </div>

              {!hasStoredPin && (
                <div>
                  <label htmlFor="settings-pin-confirm" className="block text-xs text-[#A1A1AA]">
                    Confirm Passcode
                  </label>
                  <input
                    id="settings-pin-confirm"
                    type="password"
                    value={confirmPinInput}
                    onChange={(e) => setConfirmPinInput(e.target.value)}
                    placeholder="Re-enter passcode..."
                    className="mt-1 w-full rounded-lg border border-[#27272A] bg-[#111318] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#3B82F6] focus:outline-none"
                  />
                </div>
              )}

              {pinError && <p className="text-xs text-red-400">{pinError}</p>}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>{hasStoredPin ? 'Unlock Console' : 'Set Passcode & Unlock'}</span>
                </button>
                {hasStoredPin && (
                  <button
                    type="button"
                    onClick={handleResetPasscode}
                    className="text-xs text-[#71717A] hover:text-[#D4D4D8] underline"
                  >
                    Reset Passcode
                  </button>
                )}
              </div>
            </form>
          ) : (
            <div className="mt-5 space-y-5">
              {/* Protected Tabs */}
              <div className="flex flex-wrap gap-2 border-b border-[#27272A] pb-3">
                {[
                  { id: 'audit' as const, label: 'Reliability Audit', icon: Activity },
                  { id: 'router' as const, label: 'Model Router', icon: Cpu },
                  { id: 'security' as const, label: 'Security & Audit', icon: Shield },
                  { id: 'architecture' as const, label: 'Architecture & Tests', icon: Layers },
                  { id: 'vaults' as const, label: 'Internal Modules', icon: Sliders },
                ].map((t) => {
                  const Icon = t.icon;
                  const active = protectedTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setProtectedTab(t.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#2563EB] text-white'
                          : 'border border-[#27272A] bg-[#09090B] text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Live Reliability Audit */}
              {protectedTab === 'audit' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[#A1A1AA]">
                      {auditReport
                        ? `Last audited: ${new Date(auditReport.checkedAt).toLocaleTimeString()} · Healthy ${auditReport.summary.healthy}/${auditReport.summary.total} · Degraded ${auditReport.summary.degraded} · Unavailable ${auditReport.summary.unavailable}`
                        : 'Inspecting all internal intelligence modules and external runtime dependencies...'}
                    </div>
                    <button
                      type="button"
                      onClick={() => void runReliabilityAudit()}
                      disabled={auditLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#09090B] px-3 py-1.5 text-xs font-medium text-[#E4E4E7] hover:border-[#3F3F46] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? 'animate-spin' : ''}`} />
                      <span>Run Live Audit</span>
                    </button>
                  </div>

                  {auditError && (
                    <div className="rounded-lg border border-red-900/60 bg-red-950/30 p-3 text-xs text-red-200">
                      {auditError}
                    </div>
                  )}

                  {auditReport && (
                    <div className="divide-y divide-[#27272A] overflow-hidden rounded-xl border border-[#27272A] bg-[#09090B]">
                      {auditReport.modules.map((mod) => (
                        <div key={mod.id} className="flex items-start justify-between gap-4 px-4 py-3 text-xs">
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[#F4F4F5]">{mod.name}</div>
                            <div className="mt-0.5 text-[#A1A1AA]">{mod.detail}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 font-mono uppercase text-[11px]">
                            {mod.status === 'healthy' ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                <span className="text-emerald-400">Healthy</span>
                              </>
                            ) : mod.status === 'degraded' ? (
                              <>
                                <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                                <span className="text-amber-400">Degraded</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="h-3.5 w-3.5 text-red-400" />
                                <span className="text-red-400">Unavailable</span>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {modelCatalog && (
                    <div className="rounded-xl border border-[#27272A] bg-[#09090B] p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#F4F4F5]">
                          Live Gemini Model Discovery (`ListModels`)
                        </span>
                        <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                          v1: {modelCatalog.v1Count} · v1beta: {modelCatalog.v1betaCount}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1 text-[#A1A1AA]">
                        {modelCatalog.transcriptionCandidates.map((cand) => (
                          <div key={`${cand.apiVersion}-${cand.model}`} className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="text-[#3B82F6]">{cand.apiVersion}</span>
                            <span className="text-[#F4F4F5]">{cand.model}</span>
                            <span className="font-sans text-[#71717A]">— {cand.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Model Router */}
              {protectedTab === 'router' && (
                <div className="rounded-xl border border-[#27272A] bg-[#09090B]">
                  <ModelRouterPanel
                    routerConfig={state.routerConfig}
                    providerHealth={state.providerHealth}
                    feedback={state.feedback}
                    hasApiKey={state.hasApiKey}
                    onUpdateConfig={onUpdateRouterConfig}
                    onResetHealth={onResetHealth}
                  />
                </div>
              )}

              {/* Tab 3: Security & Audit */}
              {protectedTab === 'security' && (
                <div className="rounded-xl border border-[#27272A] bg-[#09090B]">
                  <SecurityAuditPanel
                    permissions={state.permissions}
                    auditLogs={state.auditLogs}
                    securityScans={state.securityScans ?? []}
                    securityThreats={state.securityThreats ?? []}
                    securityBackups={state.securityBackups ?? []}
                    onUpdatePermissions={onUpdatePermissions}
                    onRefreshState={onRefreshState}
                  />
                </div>
              )}

              {/* Tab 4: Architecture & Engine Diagnostics */}
              {protectedTab === 'architecture' && (
                <div className="rounded-xl border border-[#27272A] bg-[#09090B]">
                  <ArchitecturePanel
                    memories={state.memories}
                    routerConfig={state.routerConfig}
                    permissions={state.permissions}
                  />
                </div>
              )}

              {/* Tab 5: Internal Module Inspector (preserved & accessible strictly inside Protected Settings) */}
              {protectedTab === 'vaults' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['memory', 'Memory Vault'],
                        ['documents', 'Document Hub'],
                        ['research', 'Web Research'],
                        ['voice', 'Voice Studio'],
                        ['vision', 'Vision Studio'],
                        ['decision', 'Decision Lab'],
                        ['creative', 'Creative Studio'],
                        ['computer', 'Computer Use'],
                        ['agents', 'Agent Workflows'],
                        ['coding', 'Coding Studio'],
                        ['education', 'Education Tutor'],
                        ['market', 'Market Simulator'],
                      ] as Array<[InternalVaultId, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setInternalVault(id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          internalVault === id
                            ? 'bg-[#2563EB] text-white'
                            : 'border border-[#27272A] bg-[#09090B] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="h-[620px] overflow-hidden rounded-xl border border-[#27272A] bg-[#09090B]">
                    {internalVault === 'memory' && (
                      <MemoryVault
                        memories={state.memories}
                        projects={state.memoryProjects ?? []}
                        permissions={state.permissions}
                        onCreateMemory={onCreateMemory}
                        onUpdateMemory={onUpdateMemory}
                        onDeleteMemory={onDeleteMemory}
                        onUpdatePermissions={onUpdatePermissions}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'documents' && (
                      <DocumentHub
                        permissions={state.permissions}
                        documents={state.documents ?? []}
                        generatedDocuments={state.generatedDocuments ?? []}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'research' && (
                      <ResearchPanel
                        permissions={state.permissions}
                        researchHistory={state.researchHistory ?? []}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'voice' && (
                      <VoiceStudio
                        permissions={state.permissions}
                        voiceHistory={state.voiceHistory ?? []}
                        voicePreferences={state.voicePreferences}
                        onNavigateTab={() => undefined}
                        onNewConversation={onCreateSession}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'vision' && (
                      <VisionStudio
                        permissions={state.permissions}
                        visionHistory={state.visionHistory ?? []}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'decision' && (
                      <DecisionStudio
                        decisions={state.decisions ?? []}
                        onRefreshState={onRefreshState}
                        onOpenAgentsTab={() => setInternalVault('agents')}
                      />
                    )}
                    {internalVault === 'creative' && (
                      <CreativeStudio
                        permissions={state.permissions}
                        creativeProjects={state.creativeProjects ?? []}
                        hasApiKey={state.hasApiKey}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'computer' && (
                      <ComputerUseStudio
                        permissions={state.permissions}
                        computerUseTasks={state.computerUseTasks ?? []}
                        emergencyStopped={Boolean(state.computerEmergencyStopped)}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'agents' && (
                      <AgentStudio
                        permissions={state.permissions}
                        agentTasks={state.agentTasks ?? []}
                        workflows={state.workflows ?? []}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'coding' && (
                      <CodingStudio
                        codeChanges={state.codeChanges ?? []}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'education' && (
                      <EducationTutorPanel
                        topicMastery={state.topicMastery ?? []}
                        studyPlan={state.studyPlan ?? []}
                        onRefreshState={onRefreshState}
                      />
                    )}
                    {internalVault === 'market' && (
                      <MarketIntelligencePanel
                        permissions={state.permissions}
                        paperPortfolio={state.paperPortfolio}
                        onRefreshState={onRefreshState}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
