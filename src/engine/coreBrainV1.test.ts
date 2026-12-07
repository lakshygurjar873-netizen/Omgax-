import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrioritizedPlan,
  detectAndroidDeviceIntent,
  detectIntentAndAmbiguity,
  detectToolRequirements,
  routeTask,
} from './taskRouter';
import {
  buildConversationContext,
  detectMemorySaveCandidate,
} from './memoryEngine';
import { analyzeClaimsAndAssumptions, runSelfCheck } from './selfCheck';
import { shouldSkipEmbeddingLookup } from './routerResilience';
import { MemoryItem, PermissionSettings, RouterConfig } from './types';

const DEFAULT_ROUTER: RouterConfig = {
  primaryModel: 'gemini-4-hydrogen',
  fallbackModel: 'gemini-3.1-flash-lite',
  autoRoute: true,
  enableCache: true,
  timeoutMs: 8000,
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
};

test('Core Brain V1: auto-detects all 7 tool requirements including image vs document and Android device capability', () => {
  const imageRoute = routeTask({
    query: 'Analyze this screenshot and calculate 120 * 5 + 10% of 500',
    attachmentMimeTypes: ['image/png'],
    routerConfig: DEFAULT_ROUTER,
    permissions: DEFAULT_PERMISSIONS,
  });

  assert.ok(imageRoute.requiredTools?.includes('image_understanding'));
  assert.ok(imageRoute.requiredTools?.includes('calculations'));
  assert.equal(imageRoute.requiredTools?.includes('document_analysis'), false);
  assert.equal(imageRoute.selectedModel, 'gemini-4-hydrogen');

  const docRoute = routeTask({
    query: 'Summarize our project preferences from this PDF and remember what we decided earlier',
    attachmentMimeTypes: ['application/pdf'],
    routerConfig: DEFAULT_ROUTER,
    permissions: DEFAULT_PERMISSIONS,
  });

  assert.ok(docRoute.requiredTools?.includes('document_analysis'));
  assert.ok(docRoute.requiredTools?.includes('memory_retrieval'));
  assert.equal(docRoute.category, 'document_analysis');

  const multiTool = detectToolRequirements({
    query: 'Search latest 2026 Kotlin compiler benchmarks and debug this code',
    androidCapability: detectAndroidDeviceIntent('Search latest 2026 Kotlin compiler benchmarks and debug this code'),
  });
  assert.ok(multiTool.includes('web_research'));
  assert.ok(multiTool.includes('coding'));
  assert.equal(multiTool.includes('android_device'), false);
});

test('Core Brain V1: detects Android device actions safely with confirmation gate and honest bridge status', () => {
  const alarmReq = detectAndroidDeviceIntent('Set an alarm for 6:30 AM tomorrow');
  assert.equal(alarmReq.detected, true);
  assert.equal(alarmReq.action, 'alarm');
  assert.equal(alarmReq.requiresConfirmation, true);
  assert.equal(alarmReq.runtimeStatus, 'requires_android_bridge');
  assert.equal(alarmReq.androidIntentSpec, 'android.intent.action.SET_ALARM');

  // Ensure writing Kotlin alarm code does NOT trigger Android device hardware execution
  const codingReq = detectAndroidDeviceIntent('Write Kotlin code using Android Studio to schedule WorkManager');
  assert.equal(codingReq.detected, false);
  assert.equal(codingReq.runtimeStatus, 'not_applicable');

  const routedAlarm = routeTask({
    query: 'Turn on Wi-Fi and open WhatsApp',
    routerConfig: DEFAULT_ROUTER,
    permissions: DEFAULT_PERMISSIONS,
  });
  assert.ok(routedAlarm.requiredTools?.includes('android_device'));
  assert.ok(
    routedAlarm.plannedTasks?.some(
      (step) => step.priority === 'critical' && step.tool === 'android_device' && step.requiresConfirmation
    )
  );
});

test('Core Brain V1: detects intent ambiguity, conflicting constraints, and prioritizes critical steps', () => {
  const vague = detectIntentAndAmbiguity({
    query: 'Fix it',
    category: 'coding',
    requiredTools: ['coding'],
    hasAttachments: false,
    hasHistory: false,
  });
  assert.equal(vague.ambiguity.isAmbiguous, true);
  assert.ok(vague.ambiguity.clarifyingQuestions.length >= 1);

  const conflict = detectIntentAndAmbiguity({
    query: 'Run offline only mode and give me today\'s live price via web search',
    category: 'deep_research',
    requiredTools: ['web_research'],
    hasAttachments: false,
    hasHistory: true,
  });
  assert.equal(conflict.ambiguity.isAmbiguous, true);
  assert.ok(conflict.ambiguity.reasons.some((r) => r.includes('offline-only') || r.includes('live')));

  const plan = buildPrioritizedPlan({
    category: 'coding',
    requiredTools: ['memory_retrieval', 'coding'],
    decomposedSteps: ['Inspect failing trace', 'Implement fix'],
    ambiguity: vague.ambiguity,
    androidCapability: { detected: false, requiresConfirmation: false, runtimeStatus: 'not_applicable' },
  });
  assert.equal(plan[0].priority, 'critical');
  assert.ok(plan[0].title.includes('Resolve ambiguity'));
});

test('Core Brain V1: conversation context summarization compresses older turns to save tokens', () => {
  const messages = Array.from({ length: 12 }, (_, idx) => ({
    role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    content: `Turn ${idx + 1}: Discussing modular PostgreSQL architecture, caching policy, latency budget under 150ms, and Android Room synchronization constraints in detail.`,
  }));

  const ctx = buildConversationContext(messages, '', 6);
  assert.equal(ctx.recentMessages.length, 6);
  assert.equal(ctx.summarizedCount, 6);
  assert.ok(ctx.rollingSummary.includes('Turn 1'));
  assert.ok(ctx.rollingSummary.length <= 900);
  assert.ok(ctx.tokenSavedEstimate > 0);
});

test('Core Brain V1: deterministic memory candidate detector triggers only on durable user preferences/decisions', () => {
  assert.equal(detectMemorySaveCandidate('Hello OMEGAX'), null);
  assert.equal(detectMemorySaveCandidate('Calculate 45 * 20'), null);

  const pref = detectMemorySaveCandidate('I prefer PostgreSQL and clean TypeScript interfaces without emojis.');
  assert.ok(pref !== null);
  assert.equal(pref?.category, 'preference');

  const hinglishDecision = detectMemorySaveCandidate('Humne decide kiya hai ki backend Express + SQLite ke bajaye PostgreSQL par chalega.');
  assert.ok(hinglishDecision !== null);
  assert.equal(hinglishDecision?.category, 'decision');
});

test('Core Brain V1: verification engine separates verified facts, assumptions, and unsupported claims', () => {
  const memories: MemoryItem[] = [
    {
      id: 'mem-stack',
      category: 'decision',
      title: 'Database Standard',
      content: 'Use PostgreSQL for transactional storage.',
      tags: ['db'],
      importance: 5,
      approved: true,
      revisions: [],
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
  ];

  const audit = analyzeClaimsAndAssumptions({
    query: 'Analyze 2026 mobile adoption and database choice',
    responseText: [
      'Your approved Database Standard specifies PostgreSQL for transactional storage.',
      'Adoption probably depends on regional hardware pricing.',
      'Global market share reached 94% in 2026 across all segments.',
    ].join(' '),
    calculatedChecks: [],
    memories,
    sources: [],
    isOfflineFallback: false,
  });

  assert.ok(audit.verifiedClaims.some((c) => c.includes('PostgreSQL')));
  assert.ok(audit.assumptions.some((a) => a.includes('depends on')));
  assert.ok(audit.unsupportedClaims.some((u) => u.includes('94%')));

  // Fabricated device execution statement is flagged as unsupported
  const deviceClaimAudit = runSelfCheck({
    query: 'Set an alarm for 7 AM',
    responseText: 'I have set an alarm for 7 AM on your phone.',
    memories: [],
    sources: [],
  });
  assert.equal(deviceClaimAudit.overallStatus, 'caution');
  assert.ok((deviceClaimAudit.unsupportedClaims?.length ?? 0) >= 1);
});

test('Core Brain V1: embedding skip optimizer avoids redundant embedding API calls on trivial/offline/unindexed paths', () => {
  const unindexedMemories: MemoryItem[] = [
    {
      id: 'm1',
      category: 'preference',
      title: 'Theme',
      content: 'Prefer dark mode',
      tags: [],
      importance: 4,
      approved: true,
      revisions: [],
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
  ];

  const unindexedGate = shouldSkipEmbeddingLookup({
    memoryEnabled: true,
    offlineMode: false,
    memories: unindexedMemories,
    query: 'What theme do I prefer?',
  });
  assert.equal(unindexedGate.skip, true);

  const indexedMemories: MemoryItem[] = [
    { ...unindexedMemories[0], embedding: [0.1, 0.2, 0.3] },
  ];

  const greetingGate = shouldSkipEmbeddingLookup({
    memoryEnabled: true,
    offlineMode: false,
    memories: indexedMemories,
    query: 'Hello!',
    requiredTools: [],
  });
  assert.equal(greetingGate.skip, true);

  const semanticGate = shouldSkipEmbeddingLookup({
    memoryEnabled: true,
    offlineMode: false,
    memories: indexedMemories,
    query: 'Remember my theme preference?',
    requiredTools: ['memory_retrieval'],
  });
  assert.equal(semanticGate.skip, false);
});
