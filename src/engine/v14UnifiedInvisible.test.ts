import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage } from './languageDetector';
import { executeWithResilience } from './routerResilience';
import { routeTask } from './taskRouter';
import {
  UnifiedTaskRegistry,
  buildPreInferenceContextBlock,
  buildUnifiedLocalFallbackResponse,
  planUnifiedOrchestration,
} from './unifiedOrchestrator';
import { PermissionSettings, RouterConfig } from './types';

const DEFAULT_ROUTER_CONFIG: RouterConfig = {
  primaryModel: 'gemini-4-hydrogen',
  fallbackModel: 'gemini-3.1-flash-lite',
  autoRoute: true,
  enableCache: false,
  timeoutMs: 4000,
  maxRetries: 1,
  offlineMode: false,
};

const DEFAULT_PERMISSIONS: PermissionSettings = {
  webSearchGrounding: true,
  memoryEnabled: true,
  memoryAutoSuggest: true,
  voiceTranscription: true,
  textToSpeech: true,
  documentAnalysis: true,
  agentExecution: true,
  requireConfirmForDestructiveMemory: true,
  visionAnalysis: true,
  creativeGeneration: true,
  computerUse: true,
};

test('planUnifiedOrchestration automatically detects multi-capability intents without UI mode switches', () => {
  const researchCode = planUnifiedOrchestration({
    query: 'Compare the latest 2026 Kotlin benchmarks and fix TypeError: Cannot read properties of undefined\n    at App.kt:12',
    attachments: [{ name: 'metrics.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', sizeBytes: 1024 }],
  });

  assert.equal(researchCode.needsLiveResearch, true);
  assert.equal(researchCode.hasDocumentAttachments, true);
  assert.equal(researchCode.hasStackTrace, true);
  assert.ok(researchCode.capabilities.includes('web_research'));
  assert.ok(researchCode.capabilities.includes('coding'));
  assert.ok(researchCode.capabilities.includes('documents'));
  assert.ok(researchCode.capabilities.includes('decision'));

  const visionPlan = planUnifiedOrchestration({
    query: 'Read the text inside this photo',
    attachments: [{ name: 'note.png', mimeType: 'image/png', sizeBytes: 2048 }],
  });
  assert.equal(visionPlan.hasImageAttachments, true);
  assert.ok(visionPlan.capabilities.includes('vision'));

  const desktopPlan = planUnifiedOrchestration({
    query: 'Open Photoshop on Windows Desktop and edit my photo',
  });
  assert.ok(desktopPlan.desktopUnsupportedReason);
  assert.ok(desktopPlan.capabilities.includes('computer_use'));
});

test('UnifiedTaskRegistry enforces session concurrency limits and aborts active requests on cancel', () => {
  const registry = new UnifiedTaskRegistry(2, 5);
  const r1 = registry.register('session-1', 'req-1');
  const r2 = registry.register('session-1', 'req-2');
  const r3 = registry.register('session-1', 'req-3');

  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, false);
  assert.equal(registry.listActive().length, 2);

  const abortedById = registry.cancelByRequestId('req-1');
  assert.equal(abortedById, true);
  assert.equal(r1.record?.controller.signal.aborted, true);
  assert.equal(registry.listActive().length, 1);

  const cancelledCount = registry.cancelBySession('session-1');
  assert.equal(cancelledCount, 1);
  assert.equal(r2.record?.controller.signal.aborted, true);
  assert.equal(registry.listActive().length, 0);
});

test('executeWithResilience stops immediately on external AbortSignal without burning retries', async () => {
  const routing = routeTask({
    query: 'Summarize distributed consensus',
    routerConfig: DEFAULT_ROUTER_CONFIG,
    permissions: DEFAULT_PERMISSIONS,
  });
  const externalController = new AbortController();
  let calls = 0;

  setTimeout(() => externalController.abort(), 30);

  await assert.rejects(
    () =>
      executeWithResilience({
        routing,
        routerConfig: DEFAULT_ROUTER_CONFIG,
        query: 'Summarize distributed consensus',
        memoryDigest: 'none',
        healthMap: {
          'gemini-4-hydrogen': {
            modelId: 'gemini-4-hydrogen',
            label: 'Primary',
            role: 'Primary',
            status: 'healthy',
            requests: 0,
            failures: 0,
            avgLatencyMs: 0,
            totalInputTokens: 0,
            totalOutputTokens: 0,
            estimatedCostUsd: 0,
            lastCheckedAt: new Date().toISOString(),
          },
          'gemini-3.1-flash-lite': {
            modelId: 'gemini-3.1-flash-lite',
            label: 'Fast',
            role: 'Fast',
            status: 'healthy',
            requests: 0,
            failures: 0,
            avgLatencyMs: 0,
            totalInputTokens: 0,
            totalOutputTokens: 0,
            estimatedCostUsd: 0,
            lastCheckedAt: new Date().toISOString(),
          },
          'local-deterministic': {
            modelId: 'local-deterministic',
            label: 'Local',
            role: 'Local',
            status: 'healthy',
            requests: 0,
            failures: 0,
            avgLatencyMs: 0,
            totalInputTokens: 0,
            totalOutputTokens: 0,
            estimatedCostUsd: 0,
            lastCheckedAt: new Date().toISOString(),
          },
        },
        externalSignal: externalController.signal,
        invoker: async (_model, signal) => {
          calls += 1;
          await new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')));
          });
          return { text: 'unreachable', inputTokens: 0, outputTokens: 0 };
        },
      }),
    /cancelled by user/i
  );

  assert.equal(calls, 1);
});

test('buildPreInferenceContextBlock and buildUnifiedLocalFallbackResponse surface parsed docs & stack traces cleanly', () => {
  const query = 'TypeError: Cannot read properties of undefined (reading "id")\n    at handler (server.ts:42:10)';
  const plan = planUnifiedOrchestration({
    query,
    attachments: [{ name: 'notes.txt', mimeType: 'text/plain', sizeBytes: 120 }],
  });

  const ctx = buildPreInferenceContextBlock({
    query,
    plan,
    parsedDocumentsText: ['--- Attachment: notes.txt ---\nQ3 revenue target is INR 50L.'],
    retrievedDocChunks: [],
    recalledMemories: [],
  });

  assert.ok(ctx.includes('Q3 revenue target is INR 50L.'));
  assert.ok(ctx.includes('Stack Trace Static Analysis'));

  const fallback = buildUnifiedLocalFallbackResponse({
    query,
    language: detectLanguage(query),
    memories: [],
    plan,
    parsedDocumentsText: ['--- Attachment: notes.txt ---\nQ3 revenue target is INR 50L.'],
    reasonForFallback: '429 quota exceeded',
  });

  assert.ok(fallback.text.includes('Q3 revenue target is INR 50L.'));
  assert.ok(fallback.text.includes('Stack Trace Diagnosis'));
});
