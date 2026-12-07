import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Eye,
  FileText,
  FolderOpen,
  Globe,
  Monitor,
  OctagonAlert,
  Play,
  RotateCcw,
  Save,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ComputerCapabilityStatus,
  ComputerScreenAnalysis,
  ComputerSessionSnapshot,
  ComputerUiElement,
  ComputerUseTask,
  PermissionSettings,
} from '../engine/types';

interface ComputerUseStudioProps {
  permissions: PermissionSettings;
  computerUseTasks: ComputerUseTask[];
  emergencyStopped: boolean;
  onRefreshState: () => Promise<void>;
}

interface SandboxTargetOption {
  url: string;
  label: string;
  description: string;
}

interface SandboxFileEntry {
  name: string;
  sizeBytes: number;
  updatedAt: string;
}

interface PendingApprovalPrompt {
  action: 'click' | 'type' | 'delete_file';
  category?: string;
  reason: string;
  targetSelector?: string;
  targetLabel?: string;
  textInput?: string;
  filePath?: string;
}

export function ComputerUseStudio({
  permissions,
  computerUseTasks,
  emergencyStopped,
  onRefreshState,
}: ComputerUseStudioProps) {
  const [capabilities, setCapabilities] = useState<ComputerCapabilityStatus | null>(null);
  const [sandboxTargets, setSandboxTargets] = useState<SandboxTargetOption[]>([]);
  const [snapshot, setSnapshot] = useState<ComputerSessionSnapshot | null>(null);
  const [analysis, setAnalysis] = useState<ComputerScreenAnalysis | null>(null);
  const [sandboxFiles, setSandboxFiles] = useState<SandboxFileEntry[]>([]);
  const [localTasks, setLocalTasks] = useState<ComputerUseTask[]>(computerUseTasks);
  const [isStopped, setIsStopped] = useState<boolean>(emergencyStopped);

  const [targetUrl, setTargetUrl] = useState<string>('sandbox://browser-form');
  const [useAiVision, setUseAiVision] = useState<boolean>(false);
  const [selectedElement, setSelectedElement] = useState<ComputerUiElement | null>(null);
  const [typeValue, setTypeValue] = useState<string>('OMEGAX V13 Verification');
  const [goalInput, setGoalInput] = useState<string>(
    'Open sandbox://browser-form, type "V13 Browser Test" and click "Save Note"'
  );
  const [includeWebResearch, setIncludeWebResearch] = useState<boolean>(false);

  const [newFileName, setNewFileName] = useState<string>('computer-summary.txt');
  const [newFileContent, setNewFileContent] = useState<string>(
    'Verified workspace note created via OMEGAX V13.'
  );
  const [previewedFile, setPreviewedFile] = useState<{ path: string; content: string } | null>(null);

  const [busy, setBusy] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState<PendingApprovalPrompt | null>(null);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    setLocalTasks(computerUseTasks);
  }, [computerUseTasks]);

  useEffect(() => {
    setIsStopped(emergencyStopped);
  }, [emergencyStopped]);

  const loadCapabilities = useCallback(async () => {
    try {
      const res = await fetch('/api/computer/capabilities');
      if (!res.ok) return;
      const data = (await res.json()) as {
        capabilities: ComputerCapabilityStatus;
        sandboxTargets: SandboxTargetOption[];
        snapshot: ComputerSessionSnapshot | null;
        sandboxFiles: SandboxFileEntry[];
        tasks: ComputerUseTask[];
        emergencyStopped: boolean;
      };
      setCapabilities(data.capabilities);
      setSandboxTargets(data.sandboxTargets ?? []);
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        setAnalysis(data.snapshot.analysis ?? null);
      }
      setSandboxFiles(data.sandboxFiles ?? []);
      if (Array.isArray(data.tasks)) setLocalTasks(data.tasks);
      setIsStopped(Boolean(data.emergencyStopped));
    } catch {
      // Non-fatal initial probe
    }
  }, []);

  useEffect(() => {
    void loadCapabilities();
  }, [loadCapabilities]);

  const activeTask = localTasks[0] ?? null;

  const handleInspectUrl = async (overrideUrl?: string) => {
    const urlToOpen = (overrideUrl ?? targetUrl).trim();
    if (!urlToOpen) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setUploadedPreviewUrl(null);
    try {
      const res = await fetch('/api/computer/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: urlToOpen,
          goal: goalInput.trim() || undefined,
          useAiVision,
        }),
      });
      const data = (await res.json()) as {
        snapshot?: ComputerSessionSnapshot | null;
        analysis?: ComputerScreenAnalysis;
        aiWarning?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to inspect target screen.');
      }
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        setTargetUrl(data.snapshot.url);
      }
      if (data.analysis) setAnalysis(data.analysis);
      setStatusMessage(
        data.aiWarning
          ? `Inspected via Chromium DOM inspector (${data.aiWarning})`
          : `Inspected ${data.snapshot?.url ?? urlToOpen} — ${data.analysis?.detectedElements.length ?? 0} UI elements mapped.`
      );
      await onRefreshState();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Screen inspection failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadScreenshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      setUploadedPreviewUrl(dataUrl);
      const res = await fetch('/api/computer/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: file.type || 'image/png',
          previousImageBase64: snapshot?.screenshotBase64,
          goal: goalInput.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { analysis?: ComputerScreenAnalysis; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Uploaded screenshot analysis failed.');
      }
      if (data.analysis) {
        setAnalysis(data.analysis);
        setStatusMessage(
          `Analyzed uploaded screenshot "${file.name}" (${data.analysis.detectedElements.length} UI elements detected).`
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Screenshot upload failed.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const runDirectAction = async (payload: {
    action: string;
    targetSelector?: string;
    targetLabel?: string;
    textInput?: string;
    scrollDeltaY?: number;
    filePath?: string;
    approved?: boolean;
  }) => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/computer/interact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        requiresApproval?: boolean;
        approvalCategory?: string;
        reason?: string;
        detail?: string;
        snapshot?: ComputerSessionSnapshot | null;
        analysis?: ComputerScreenAnalysis;
        sandboxFiles?: SandboxFileEntry[];
        fileData?: { path: string; content: string };
        error?: string;
      };

      if (res.status === 409 && data.requiresApproval) {
        setPendingApproval({
          action: (payload.action as PendingApprovalPrompt['action']) || 'click',
          category: data.approvalCategory,
          reason: data.reason || 'This action modifies important state and requires explicit confirmation.',
          targetSelector: payload.targetSelector,
          targetLabel: payload.targetLabel,
          textInput: payload.textInput,
          filePath: payload.filePath,
        });
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || 'Computer action failed.');
      }

      setPendingApproval(null);
      if (data.snapshot) setSnapshot(data.snapshot);
      if (data.analysis) setAnalysis(data.analysis);
      if (Array.isArray(data.sandboxFiles)) setSandboxFiles(data.sandboxFiles);
      if (data.fileData) setPreviewedFile(data.fileData);
      if (data.detail) setStatusMessage(data.detail);
      await onRefreshState();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlanTask = async () => {
    if (!goalInput.trim()) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/computer/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: goalInput.trim(),
          targetUrl: targetUrl.trim() || undefined,
          includeWebResearch,
        }),
      });
      const data = (await res.json()) as ComputerUseTask & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to plan task.');
      }
      setLocalTasks((prev) => [data, ...prev.filter((t) => t.id !== data.id)]);
      setStatusMessage(
        data.status === 'unsupported'
          ? `Detected unsupported native desktop request: ${data.unsupportedReason}`
          : `Planned ${data.steps.length} execution step(s).`
      );
      await onRefreshState();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Planning failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteTask = async (taskId: string, approveSensitive: boolean) => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/computer/tasks/${taskId}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approveSensitive }),
      });
      const data = (await res.json()) as {
        task?: ComputerUseTask;
        snapshot?: ComputerSessionSnapshot | null;
        sandboxFiles?: SandboxFileEntry[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Task execution failed.');
      }
      if (data.task) {
        setLocalTasks((prev) => prev.map((t) => (t.id === data.task!.id ? data.task! : t)));
        setStatusMessage(data.task.finalSummary || `Task status: ${data.task.status}`);
      }
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        setAnalysis(data.snapshot.analysis ?? null);
      }
      if (Array.isArray(data.sandboxFiles)) setSandboxFiles(data.sandboxFiles);
      await onRefreshState();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Task execution error.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelTask = async (taskId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/computer/tasks/${taskId}/cancel`, { method: 'POST' });
      if (res.ok) {
        const updated = (await res.json()) as ComputerUseTask;
        setLocalTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        setStatusMessage('Cancelled task.');
        await onRefreshState();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTaskMemory = async (taskId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/computer/tasks/${taskId}/save-memory`, { method: 'POST' });
      const data = (await res.json()) as { task?: ComputerUseTask; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not save to memory.');
      if (data.task) {
        setLocalTasks((prev) => prev.map((t) => (t.id === data.task!.id ? data.task! : t)));
      }
      setStatusMessage('Saved verified task outcome to OMEGAX Memory Brain.');
      await onRefreshState();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save memory failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmergencyStop = async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/computer/emergency-stop', { method: 'POST' });
      const data = (await res.json()) as {
        emergencyStopped: boolean;
        closedPages: number;
        tasks?: ComputerUseTask[];
      };
      setIsStopped(true);
      setPendingApproval(null);
      if (Array.isArray(data.tasks)) setLocalTasks(data.tasks);
      setStatusMessage(
        `Emergency Stop engaged: halted active tasks and closed ${data.closedPages} Chromium session(s).`
      );
      await loadCapabilities();
      await onRefreshState();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Emergency stop failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResume = async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/computer/resume', { method: 'POST' });
      if (res.ok) {
        setIsStopped(false);
        setStatusMessage('Computer Use resumed. Ready for inspected actions.');
        await loadCapabilities();
        await onRefreshState();
      }
    } finally {
      setBusy(false);
    }
  };

  const displayElements = analysis?.detectedElements ?? snapshot?.elements ?? [];
  const activeScreenshotSrc = uploadedPreviewUrl
    ? uploadedPreviewUrl
    : snapshot?.screenshotBase64
      ? `data:image/png;base64,${snapshot.screenshotBase64}`
      : null;

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header + Emergency Stop Control */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Autonomous Computer Intelligence (V13)
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Visual screen understanding, verified headless Chromium workflows, sandboxed workspace files, and human approval checkpoints.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isStopped ? (
              <button
                type="button"
                onClick={handleResume}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Resume Computer Use</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleEmergencyStop}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
              >
                <OctagonAlert className="h-3.5 w-3.5" />
                <span>Emergency Stop</span>
              </button>
            )}
          </div>
        </div>

        {/* Permission Guard Notice */}
        {!permissions.computerUse && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <strong>Computer Use Disabled:</strong> Enable &quot;Autonomous Computer &amp; Browser Use&quot; in Security &amp; Audit to allow Chromium inspection and workspace file actions.
            </span>
          </div>
        )}

        {/* Emergency Stop Banner */}
        {isStopped && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
            <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <strong>Emergency Stop Active:</strong> All Chromium sessions are closed and automation loops are locked until you click &quot;Resume Computer Use&quot;.
            </span>
          </div>
        )}

        {/* Capability Boundary Strip */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <span className="flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                Browser Workflows
              </span>
              <span className="shrink-0 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                {capabilities?.browserAutomationSupported ? 'READY' : 'UNAVAILABLE'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              {capabilities?.browserRuntimeDetail ?? 'Checking Chromium runtime...'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <span className="flex items-center gap-1.5">
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                File Management
              </span>
              <span className="shrink-0 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">SANDBOXED</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              Scoped to <code className="font-mono">.omegax-workspace/</code> with approval for deletions.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <span className="flex items-center gap-1.5">
                <Code2 className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                Coding Env
              </span>
              <span className="shrink-0 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">CONNECTED</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              Read-only inspection of <code className="font-mono">src/</code> architecture &amp; modules.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <span className="flex items-center gap-1.5">
                <Monitor className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                Native Desktop GUI
              </span>
              <span className="shrink-0 font-mono text-[11px] text-amber-700 dark:text-amber-400">UNSUPPORTED</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              No OS window / X11 GUI driver in web runtime; honestly blocked instead of faked.
            </p>
          </div>
        </section>

        {/* Feedback Banners */}
        {statusMessage && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}
        {errorMessage && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Human Approval Modal Gate */}
        {pendingApproval && (
          <section className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 dark:border-amber-600 dark:bg-amber-950/50">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                  <ShieldAlert className="h-4 w-4" />
                  <span>Human Approval Required ({pendingApproval.category ?? 'sensitive_action'})</span>
                </div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {pendingApproval.reason}
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  Target: <code className="font-mono">{pendingApproval.targetLabel || pendingApproval.filePath || pendingApproval.targetSelector}</code>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingApproval(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Deny &amp; Cancel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runDirectAction({
                      action: pendingApproval.action,
                      targetSelector: pendingApproval.targetSelector,
                      targetLabel: pendingApproval.targetLabel,
                      textInput: pendingApproval.textInput,
                      filePath: pendingApproval.filePath,
                      approved: true,
                    })
                  }
                  className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Approve &amp; Execute
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left 7 Cols: Live Browser & Visual Computer Understanding */}
          <div className="space-y-4 lg:col-span-7">
            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Visual Screen Understanding &amp; Live Browser
                </h3>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useAiVision}
                      onChange={(e) => setUseAiVision(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Gemini Vision Overlay</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Screenshot</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleUploadScreenshot}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {/* URL Bar + Quick Sandboxes */}
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  type="text"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="sandbox://browser-form or https://example.com"
                  aria-label="Target browser URL"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="button"
                  disabled={busy || isStopped}
                  onClick={() => handleInspectUrl()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Open &amp; Inspect</span>
                </button>
              </div>

              {sandboxTargets.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {sandboxTargets.map((st) => (
                    <button
                      key={st.url}
                      type="button"
                      disabled={busy || isStopped}
                      onClick={() => {
                        setTargetUrl(st.url);
                        void handleInspectUrl(st.url);
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        targetUrl === st.url
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Screenshot Canvas with Interactive [0..1000] Element Overlay */}
              <div className="mt-4 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950">
                {activeScreenshotSrc ? (
                  <div className="relative w-full">
                    <img
                      src={activeScreenshotSrc}
                      alt="Captured application screen"
                      className="block w-full h-auto"
                    />
                    {displayElements.slice(0, 20).map((el) => {
                      const [ymin, xmin, ymax, xmax] = el.box2d;
                      const isSel = selectedElement?.id === el.id;
                      return (
                        <button
                          key={el.id}
                          type="button"
                          title={`${el.role}: ${el.label}`}
                          onClick={() => setSelectedElement(el)}
                          style={{
                            top: `${ymin / 10}%`,
                            left: `${xmin / 10}%`,
                            height: `${Math.max(1.5, (ymax - ymin) / 10)}%`,
                            width: `${Math.max(2, (xmax - xmin) / 10)}%`,
                          }}
                          className={`absolute border transition-colors ${
                            isSel
                              ? 'border-2 border-blue-600 bg-blue-500/15'
                              : el.riskTag
                                ? 'border-amber-500/80 bg-amber-500/10 hover:bg-amber-500/20'
                                : 'border-emerald-500/70 hover:bg-emerald-500/15'
                          }`}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center px-6 py-14 text-center text-xs text-slate-500 dark:text-slate-400">
                    <Monitor className="mb-2 h-7 w-7 text-slate-400" />
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      No active Chromium screenshot yet
                    </p>
                    <p className="mt-1">
                      Click &quot;Open &amp; Inspect&quot; or choose a sandbox target above to capture a live screen with clickable UI bounding boxes.
                    </p>
                  </div>
                )}
              </div>

              {/* Direct Interaction Controls */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={typeValue}
                  onChange={(e) => setTypeValue(e.target.value)}
                  placeholder="Text to type into selected/first input..."
                  aria-label="Text to type"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="button"
                  disabled={busy || isStopped || !snapshot}
                  onClick={() =>
                    runDirectAction({
                      action: 'type',
                      targetSelector:
                        selectedElement?.role === 'input' ? selectedElement.selector : undefined,
                      targetLabel:
                        selectedElement?.role === 'input' ? selectedElement.label : undefined,
                      textInput: typeValue,
                    })
                  }
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Type Text
                </button>
                <button
                  type="button"
                  disabled={busy || isStopped || !snapshot}
                  onClick={() => runDirectAction({ action: 'scroll', scrollDeltaY: 420 })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Scroll Down
                </button>
                <button
                  type="button"
                  disabled={busy || isStopped}
                  onClick={() => runDirectAction({ action: 'code_inspect' })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Inspect Code Env
                </button>
              </div>

              {/* Pre/Post Action Verification */}
              {snapshot?.lastVerification && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                    <span>Verified Action Effect</span>
                    <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                      {snapshot.lastVerification.verified ? 'EFFECT VERIFIED' : 'NO DIFF'}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    {snapshot.lastVerification.summary}
                  </p>
                </div>
              )}

              {/* Detected UI Elements Table */}
              {displayElements.length > 0 && (
                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Detected UI Elements ({displayElements.length})
                    </span>
                    {analysis && (
                      <span className="font-mono text-[11px] text-slate-500">
                        {analysis.analysisSource}
                      </span>
                    )}
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {displayElements.map((el) => (
                      <div
                        key={el.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] uppercase text-slate-500">
                              {el.role}
                            </span>
                            <span className="truncate font-medium text-slate-900 dark:text-white">
                              {el.label}
                            </span>
                            {el.riskTag && (
                              <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400">
                                [approval: {el.riskTag}]
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                            box2d=[{el.box2d.join(', ')}] {el.selector ? `· ${el.selector}` : ''}
                          </div>
                        </div>
                        {el.clickable && snapshot && (
                          <button
                            type="button"
                            disabled={busy || isStopped}
                            onClick={() =>
                              runDirectAction({
                                action: el.role === 'input' ? 'type' : 'click',
                                targetSelector: el.selector,
                                targetLabel: el.label,
                                textInput: el.role === 'input' ? typeValue : undefined,
                              })
                            }
                            className="shrink-0 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            {el.role === 'input' ? 'Fill' : 'Click'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Right 5 Cols: Autonomous Task Planner + Sandboxed Files */}
          <div className="space-y-4 lg:col-span-5">
            {/* Autonomous Task Planner & Executor */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Autonomous Task Execution Plan
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Breaks objectives into verified steps, enforces human approval before sensitive actions, and flags unsupported native desktop requests honestly.
              </p>

              <textarea
                rows={3}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                placeholder="Describe browser workflow, workspace file task, or test objective..."
                aria-label="Autonomous computer task objective"
                className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />

              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTargetUrl('sandbox://browser-form');
                    setGoalInput('Open sandbox://browser-form, type "V13 Audit" and click "Save Note"');
                  }}
                  className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Safe Form Preset
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTargetUrl('sandbox://checkout-approval-demo');
                    setGoalInput(
                      'Open sandbox://checkout-approval-demo, type "Release v13" and click "Publish Release"'
                    );
                  }}
                  className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Approval Gate Preset
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setGoalInput('Open Adobe Photoshop on Windows Desktop and export layer')
                  }
                  className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Unsupported Desktop Test
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeWebResearch}
                    onChange={(e) => setIncludeWebResearch(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Include Research Context</span>
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePlanTask}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Plan Task</span>
                </button>
              </div>

              {activeTask && (
                <div className="mt-4 space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {activeTask.goal.slice(0, 72)}
                    </span>
                    <span className="font-mono text-[11px] uppercase text-blue-700 dark:text-blue-400">
                      {activeTask.status}
                    </span>
                  </div>

                  {activeTask.unsupportedReason && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                      {activeTask.unsupportedReason}
                    </div>
                  )}

                  <ol className="space-y-2">
                    {activeTask.steps.map((step) => (
                      <li
                        key={step.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-white">
                            {step.order}. {step.title}
                          </span>
                          <span className="font-mono text-[10px] uppercase text-slate-500">
                            {step.status}
                          </span>
                        </div>
                        {step.requiresApproval && (
                          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                            Approval gate ({step.approvalCategory}): {step.approvalReason}
                          </p>
                        )}
                        {step.output && (
                          <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                            {step.output}
                          </p>
                        )}
                        {step.error && (
                          <p className="mt-1 text-[11px] text-red-700 dark:text-red-400">
                            {step.error}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>

                  <div className="flex flex-wrap gap-2">
                    {(activeTask.status === 'planned' ||
                      activeTask.status === 'interrupted') && (
                      <button
                        type="button"
                        disabled={busy || isStopped}
                        onClick={() => handleExecuteTask(activeTask.id, false)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Execute Safe Steps</span>
                      </button>
                    )}
                    {activeTask.status === 'awaiting_approval' && (
                      <button
                        type="button"
                        disabled={busy || isStopped}
                        onClick={() => handleExecuteTask(activeTask.id, true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>Approve &amp; Continue</span>
                      </button>
                    )}
                    {(activeTask.status === 'planned' ||
                      activeTask.status === 'awaiting_approval' ||
                      activeTask.status === 'running') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleCancelTask(activeTask.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        <Square className="h-3 w-3" />
                        <span>Cancel</span>
                      </button>
                    )}
                    {activeTask.status === 'completed' && !activeTask.savedToMemoryId && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSaveTaskMemory(activeTask.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>Save Outcome to Memory</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Sandboxed Workspace File Management */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Sandboxed Workspace Files
                </h3>
                <span className="font-mono text-[11px] text-slate-500">.omegax-workspace/</span>
              </div>

              <div className="mt-3 space-y-2">
                <input
                  type="text"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  placeholder="filename.txt"
                  aria-label="Workspace filename"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <textarea
                  rows={2}
                  value={newFileContent}
                  onChange={(e) => setNewFileContent(e.target.value)}
                  placeholder="File content..."
                  aria-label="Workspace file content"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="button"
                  disabled={busy || isStopped}
                  onClick={() =>
                    runDirectAction({
                      action: 'write_file',
                      filePath: newFileName,
                      textInput: newFileContent,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Write Workspace File</span>
                </button>
              </div>

              <div className="mt-3 max-h-48 overflow-y-auto divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {sandboxFiles.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500 dark:text-slate-400">
                    No files inside .omegax-workspace/ yet.
                  </p>
                ) : (
                  sandboxFiles.map((f) => (
                    <div
                      key={f.name}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => runDirectAction({ action: 'read_file', filePath: f.name })}
                        className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-slate-800 hover:text-blue-600 dark:text-slate-200"
                      >
                        {f.name} ({f.sizeBytes} B)
                      </button>
                      <button
                        type="button"
                        disabled={busy || isStopped}
                        onClick={() => runDirectAction({ action: 'delete_file', filePath: f.name })}
                        aria-label={`Delete ${f.name}`}
                        className="shrink-0 rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {previewedFile && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <div className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    {previewedFile.path}
                  </div>
                  <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-slate-600 dark:text-slate-400">
                    {previewedFile.content}
                  </pre>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
