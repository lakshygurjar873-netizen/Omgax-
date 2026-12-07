import React from 'react';
import { RefreshCw } from 'lucide-react';
import { FeedbackEntry, ModelId, ProviderHealth, RouterConfig } from '../engine/types';

interface ModelRouterPanelProps {
  routerConfig: RouterConfig;
  providerHealth: Record<ModelId, ProviderHealth>;
  feedback: FeedbackEntry[];
  hasApiKey: boolean;
  onUpdateConfig: (patch: Partial<RouterConfig>) => Promise<void>;
  onResetHealth: () => Promise<void>;
}

export function ModelRouterPanel({
  routerConfig,
  providerHealth,
  feedback,
  hasApiKey,
  onUpdateConfig,
  onResetHealth,
}: ModelRouterPanelProps) {
  const providers = Object.values(providerHealth);

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Multi-Model AI Router & Telemetry
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Configure automatic task routing, primary and fallback providers, caching, timeouts, and inspect live usage.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetHealth}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reset Metrics</span>
          </button>
        </div>

        {/* Cloud Key Status Notice */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="font-semibold text-slate-900 dark:text-white">Server Key Status: </span>
          <span className="text-slate-600 dark:text-slate-300">
            {hasApiKey
              ? 'Server-side GEMINI_API_KEY is configured and active. Never exposed to browser clients.'
              : 'GEMINI_API_KEY is not set in environment; cloud providers will automatically fall back to the Local Deterministic Engine.'}
          </span>
        </div>

        {/* Provider Health Table */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Provider Health & Cost Ledger
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Provider</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Requests</th>
                  <th className="px-4 py-3 text-right">Failures</th>
                  <th className="px-4 py-3 text-right">Avg Latency</th>
                  <th className="px-4 py-3 text-right">Tokens (In / Out)</th>
                  <th className="px-5 py-3 text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {providers.map((p) => (
                  <tr key={p.modelId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900 dark:text-white">{p.label}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{p.role}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`text-xs font-medium capitalize ${
                          p.status === 'healthy'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : p.status === 'degraded'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {p.requests}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {p.failures}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {p.avgLatencyMs}ms
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {p.totalInputTokens} / {p.totalOutputTokens}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      ${p.estimatedCostUsd.toFixed(5)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Router Configuration */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Routing & Resilience Controls
          </h3>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="primary-model" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Primary Model
              </label>
              <select
                id="primary-model"
                value={routerConfig.primaryModel}
                onChange={(e) => onUpdateConfig({ primaryModel: e.target.value as ModelId })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Reasoning & Coding)</option>
                <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (Low Latency)</option>
                <option value="local-deterministic">Local Deterministic Engine (Offline)</option>
              </select>
            </div>

            <div>
              <label htmlFor="fallback-model" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Fallback Model
              </label>
              <select
                id="fallback-model"
                value={routerConfig.fallbackModel}
                onChange={(e) => onUpdateConfig({ fallbackModel: e.target.value as ModelId })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
                <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                <option value="local-deterministic">Local Deterministic Engine</option>
              </select>
            </div>

            <div>
              <label htmlFor="timeout-ms" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Request Timeout (ms)
              </label>
              <input
                id="timeout-ms"
                type="number"
                min={2000}
                max={60000}
                step={1000}
                value={routerConfig.timeoutMs}
                onChange={(e) => onUpdateConfig({ timeoutMs: Number(e.target.value) || 25000 })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="max-retries" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Max Retries Before Fallback
              </label>
              <input
                id="max-retries"
                type="number"
                min={0}
                max={3}
                value={routerConfig.maxRetries}
                onChange={(e) => onUpdateConfig({ maxRetries: Math.min(3, Math.max(0, Number(e.target.value) || 0)) })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div className="mt-5 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            {[
              {
                key: 'autoRoute' as const,
                title: 'Automatic Intelligent Task Routing',
                desc: 'Classify each request across 9 domains and select optimal thinking depth automatically.',
              },
              {
                key: 'enableCache' as const,
                title: 'Deterministic Response Cache (5m TTL)',
                desc: 'Reuse verified answers for identical non-web-search queries to minimize latency and token spend.',
              },
              {
                key: 'offlineMode' as const,
                title: 'Offline Deterministic Mode',
                desc: 'Bypass cloud API calls and route exclusively to local math verification and memory retrieval.',
              },
            ].map((toggle) => {
              const checked = routerConfig[toggle.key];
              return (
                <div key={toggle.key} className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{toggle.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{toggle.desc}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={toggle.title}
                    onClick={() => onUpdateConfig({ [toggle.key]: !checked })}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        checked ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Adaptive Feedback History */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Adaptive Feedback & Correction Log ({feedback.length})
          </h3>
          {feedback.length === 0 ? (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              No feedback recorded yet. Use the thumbs-up or correction button below any assistant reply to guide future routing depth.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
              {feedback.slice(0, 15).map((fb) => (
                <li key={fb.id} className="py-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-white">
                      {fb.category} · {fb.modelUsed} · {fb.rating}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {new Date(fb.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {fb.correctionNote && (
                    <p className="mt-1 text-slate-600 dark:text-slate-400">{fb.correctionNote}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
