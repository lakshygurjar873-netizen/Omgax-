import React, { useState } from 'react';
import {
  CheckCircle2,
  Play,
  Plus,
  ShieldAlert,
  Square,
  Workflow,
} from 'lucide-react';
import { AGENT_TOOL_REGISTRY, isToolPermitted } from '../engine/agentEngine';
import {
  AgentTask,
  PermissionSettings,
  WorkflowTemplate,
} from '../engine/types';

interface AgentStudioProps {
  permissions: PermissionSettings;
  agentTasks: AgentTask[];
  workflows: WorkflowTemplate[];
  onRefreshState: () => Promise<void>;
}

export function AgentStudio({
  permissions,
  agentTasks,
  workflows,
  onRefreshState,
}: AgentStudioProps) {
  const [goal, setGoal] = useState('');
  const [saveResultToMemory, setSaveResultToMemory] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Workflow creator
  const [wfName, setWfName] = useState('');
  const [wfDesc, setWfDesc] = useState('');
  const [wfTemplate, setWfTemplate] = useState('');

  const handlePlan = async (goalText: string) => {
    if (!goalText.trim() || planning) return;
    setPlanning(true);
    setError(null);
    try {
      const res = await fetch('/api/agents/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goalText.trim(), saveResultToMemory }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to plan agent task.');
      setGoal('');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to plan agent task.');
    } finally {
      setPlanning(false);
    }
  };

  const handleExecute = async (taskId: string, approveSensitive: boolean) => {
    setRunningTaskId(taskId);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${taskId}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approveSensitive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Execution failed.');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed.');
    } finally {
      setRunningTaskId(null);
    }
  };

  const handleCancel = async (taskId: string) => {
    await fetch(`/api/agents/${taskId}/cancel`, { method: 'POST' });
    await onRefreshState();
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wfName.trim() || !wfTemplate.trim()) return;
    const res = await fetch('/api/workflows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: wfName.trim(),
        description: wfDesc.trim(),
        goalTemplate: wfTemplate.trim(),
      }),
    });
    if (res.ok) {
      setWfName('');
      setWfDesc('');
      setWfTemplate('');
      await onRefreshState();
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Autonomous AI Agent & Workflow Studio
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Role-specialized planning, permission-gated tool execution, human approval checkpoints for sensitive actions, and reusable workflow templates.
          </p>
        </div>

        {!permissions.agentExecution && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
            Autonomous Agent Execution is disabled in Security & Audit. Enable it there to create and run plans.
          </div>
        )}

        {/* Goal Planner */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handlePlan(goal);
          }}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-col gap-3 sm:flex-row">
            <label htmlFor="agent-goal" className="sr-only">
              Agent goal
            </label>
            <input
              id="agent-goal"
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder='Describe a multi-step goal (e.g., "Research AI agent patterns, compute 18% of 4500, and summarize workspace files")...'
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={!goal.trim() || planning || !permissions.agentExecution}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Workflow className="h-4 w-4" />
              <span>{planning ? 'Planning...' : 'Plan Agent Steps'}</span>
            </button>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={saveResultToMemory}
              onChange={(e) => setSaveResultToMemory(e.target.checked)}
            />
            <span>Include final episodic memory write step (pauses for explicit human approval)</span>
          </label>
        </form>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Planned & Executed Agent Tasks */}
          <div className="space-y-4 lg:col-span-8">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Agent Task Queue ({agentTasks.length})
            </h3>
            {agentTasks.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                Create an agent plan above or launch one from a workflow template on the right.
              </div>
            ) : (
              agentTasks.map((task) => {
                const isRunning = runningTaskId === task.id;
                return (
                  <section
                    key={task.id}
                    className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                      <div>
                        <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                          {task.goal}
                        </h4>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Status: <span className="font-medium capitalize">{task.status.replace('_', ' ')}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">{task.steps.length} steps</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(task.status === 'planned' ||
                          task.status === 'interrupted' ||
                          (task.status === 'awaiting_approval' &&
                            task.steps.some((s) => !s.requiresApproval && s.status === 'pending'))) && (
                          <button
                            type="button"
                            onClick={() => handleExecute(task.id, false)}
                            disabled={isRunning}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>
                              {isRunning
                                ? 'Running...'
                                : task.status === 'interrupted'
                                  ? 'Resume Interrupted Task'
                                  : 'Execute Plan'}
                            </span>
                          </button>
                        )}
                        {task.status === 'awaiting_approval' && (
                          <button
                            type="button"
                            onClick={() => handleExecute(task.id, true)}
                            disabled={isRunning}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Approve Sensitive Steps &amp; Finish</span>
                          </button>
                        )}
                        {(task.status === 'planned' ||
                          task.status === 'interrupted' ||
                          task.status === 'awaiting_approval' ||
                          task.status === 'running') && (
                          <button
                            type="button"
                            onClick={() => handleCancel(task.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-300 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400"
                          >
                            <Square className="h-3 w-3" />
                            <span>Cancel</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {task.steps.map((step) => (
                        <div
                          key={step.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {step.order}. {step.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
                              <span className="capitalize">{step.agentRole.replace('_', ' ')}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{step.tool}</span>
                              {step.executionMode && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono uppercase text-[10px]">{step.executionMode}</span>
                                </>
                              )}
                              {step.approvalCategory && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="capitalize text-amber-700 dark:text-amber-400">
                                    {step.approvalCategory.replace('_', ' ')} gate
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="capitalize font-medium">{step.status.replace('_', ' ')}</span>
                              {step.durationMs ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{step.durationMs}ms</span>
                                </>
                              ) : null}
                            </div>
                          </div>

                          {step.dependsOn && step.dependsOn.length > 0 && (
                            <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              Depends on {step.dependsOn.length} prior step(s)
                            </div>
                          )}

                          {step.requiresApproval && step.status === 'awaiting_approval' && (
                            <div className="mt-1.5 flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                              <ShieldAlert className="h-3.5 w-3.5" />
                              <span>Paused for human approval before modifying state or invoking external/native actions.</span>
                            </div>
                          )}

                          {step.output && (
                            <div className="mt-1.5 text-slate-700 dark:text-slate-300">{step.output}</div>
                          )}
                          {step.error && (
                            <div className="mt-1.5 text-red-600 dark:text-red-400">{step.error}</div>
                          )}
                        </div>
                      ))}
                    </div>

                    {task.finalSummary && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-slate-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-slate-200">
                        <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                          Consolidated Outcome
                        </div>
                        <div className="mt-1 whitespace-pre-wrap">{task.finalSummary}</div>
                      </div>
                    )}

                    {task.verificationReport && (
                      <div
                        className={`rounded-lg border p-3 text-xs ${
                          task.verificationReport.goalAchieved
                            ? 'border-emerald-200 bg-emerald-50/40 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200'
                            : 'border-amber-300 bg-amber-50/50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                          <span>
                            Outcome Verification:{' '}
                            {task.verificationReport.goalAchieved ? 'Goal Achieved' : 'Not Fully Achieved'}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums">
                            {task.verificationReport.completedCount} done · {task.verificationReport.pendingCount} pending ·{' '}
                            {task.verificationReport.failedCount} failed · {task.verificationReport.unavailableCount} unavailable
                          </span>
                        </div>
                        <p className="mt-1">{task.verificationReport.summary}</p>
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>

          {/* Right Column: Workflows & Tool Registry */}
          <div className="space-y-6 lg:col-span-4">
            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Reusable Workflows
              </h3>
              <div className="space-y-2.5">
                {workflows.map((wf) => (
                  <div
                    key={wf.id}
                    className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-slate-900 dark:text-white">{wf.name}</div>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/workflows/${wf.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ enabled: !wf.enabled }),
                          });
                          await onRefreshState();
                        }}
                        className="text-[11px] font-medium text-blue-600 dark:text-blue-400"
                      >
                        {wf.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-400">{wf.description}</p>
                    <button
                      type="button"
                      disabled={!wf.enabled || !permissions.agentExecution}
                      onClick={() => handlePlan(wf.goalTemplate.replace('{topic}', 'AI Agent Safety'))}
                      className="mt-2 inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600"
                    >
                      <Play className="h-3 w-3" />
                      <span>Plan from Template</span>
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleCreateWorkflow} className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Add Custom Workflow
                </div>
                <input
                  type="text"
                  required
                  value={wfName}
                  onChange={(e) => setWfName(e.target.value)}
                  placeholder="Workflow name"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <input
                  type="text"
                  value={wfDesc}
                  onChange={(e) => setWfDesc(e.target.value)}
                  placeholder="Description"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={wfTemplate}
                  onChange={(e) => setWfTemplate(e.target.value)}
                  placeholder="Goal template..."
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-slate-300 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Save Workflow</span>
                </button>
              </form>
            </section>

            <section className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Tool Registry & Gate Status
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {Object.values(AGENT_TOOL_REGISTRY).map((tool) => {
                  const status = isToolPermitted(tool.name, permissions);
                  return (
                    <div key={tool.name} className="py-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                          {tool.name}
                        </span>
                        <span
                          className={
                            !tool.availableInWebRuntime
                              ? 'text-amber-700 dark:text-amber-400'
                              : status.allowed
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {!tool.availableInWebRuntime
                            ? 'External Connector Required'
                            : status.allowed
                              ? tool.requiresApproval
                                ? 'Approval Gated'
                                : 'Allowed'
                              : 'Blocked'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-slate-500 dark:text-slate-400">{tool.description}</div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
