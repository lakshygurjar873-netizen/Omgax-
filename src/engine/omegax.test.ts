import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage } from './languageDetector';
import { classifyTask, decomposeProblem, routeTask } from './taskRouter';
import {
  applyMemoryCorrection,
  cosineSimilarity,
  exportMemoriesBundle,
  retrieveRelevantMemories,
} from './memoryEngine';
import { evaluateSafeArithmetic, runSelfCheck } from './selfCheck';
import {
  ResponseCache,
  createInitialProviderHealth,
  executeWithResilience,
  runLocalDeterministicEngine,
} from './routerResilience';
import {
  FeedbackEntry,
  MemoryItem,
  PermissionSettings,
  RouterConfig,
} from './types';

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

function makeMemory(partial: Partial<MemoryItem>): MemoryItem {
  const now = '2026-12-05T08:00:00.000Z';
  return {
    id: partial.id ?? 'mem-1',
    category: partial.category ?? 'project',
    title: partial.title ?? 'OMEGAX Database Choice',
    content: partial.content ?? 'We use PostgreSQL as the primary relational store.',
    tags: partial.tags ?? ['database', 'architecture'],
    importance: partial.importance ?? 5,
    approved: partial.approved ?? true,
    embedding: partial.embedding,
    revisions: partial.revisions ?? [],
    createdAt: now,
    updatedAt: now,
  };
}

test('language detection accurately distinguishes Hindi, Hinglish, and English', () => {
  const hindi = detectLanguage('कृपया मुझे क्वांटम कंप्यूटिंग के बारे में विस्तार से समझाइए।');
  assert.equal(hindi.language, 'hindi');
  assert.ok(hindi.devanagariRatio > 0.7);

  const hinglish = detectLanguage('Bhai mujhe apna startup plan banana hai aur budget hisab samjhao.');
  assert.equal(hinglish.language, 'hinglish');
  assert.ok(hinglish.hinglishHits.includes('mujhe'));

  const english = detectLanguage('Explain the trade-offs between eventual and strong consistency.');
  assert.equal(english.language, 'english');
});

test('task classifier routes all 9 domains accurately without manual mode switching', () => {
  assert.equal(classifyTask('Hi, how are you doing today?').category, 'general_conversation');
  assert.equal(classifyTask('Calculate (125 * 48) + 15% of 2000').category, 'mathematics');
  assert.equal(classifyTask('Explain quantum entanglement and entropy in thermodynamics').category, 'science');
  assert.equal(classifyTask('Debug this TypeScript async function and SQL query').category, 'coding');
  assert.equal(classifyTask('Run deep research with latest 2026 citations on AI benchmarks').category, 'deep_research');
  assert.equal(classifyTask('Write a short inspiring sci-fi story about a navigator').category, 'creative');
  assert.equal(classifyTask('Summarize this uploaded PDF report', true).category, 'document_analysis');
  assert.equal(classifyTask('Remember what my project preference was earlier?').category, 'knowledge_retrieval');
  assert.equal(classifyTask('Help me plan a 6-month roadmap and decide between options').category, 'planning_decision');
});

test('adaptive feedback upgrades routing depth when fast tier receives negative feedback', () => {
  const feedback: FeedbackEntry[] = [
    {
      id: 'fb-1',
      messageId: 'm-1',
      sessionId: 's-1',
      category: 'mathematics',
      modelUsed: 'gemini-3.1-flash-lite',
      rating: 'incorrect',
      correctionNote: 'Missed multi-step compounding.',
      createdAt: '2026-12-05T08:00:00.000Z',
    },
  ];

  const decision = routeTask({
    query: '12 * 14',
    routerConfig: DEFAULT_ROUTER,
    permissions: DEFAULT_PERMISSIONS,
    feedback,
  });

  assert.equal(decision.category, 'mathematics');
  assert.equal(decision.selectedModel, 'gemini-4-hydrogen');
  assert.equal(decision.thinkingDepth, 'XHIGH');
  assert.ok(decision.adaptiveAdjustment?.includes('promoted mathematics'));
});

test('problem decomposition splits multi-part complex requests into actionable steps', () => {
  const steps = decomposeProblem(
    'Design the database schema; implement API validation; and also write unit tests.',
    'coding'
  );
  assert.equal(steps.length, 3);
  assert.ok(steps[0].includes('database schema'));
});

test('safe arithmetic evaluator and self-check catch wrong answers and verify exact math', () => {
  assert.equal(evaluateSafeArithmetic('(15 + 25) * 3 - 20 / 4'), 115);
  assert.equal(evaluateSafeArithmetic('process.exit(1)'), null);

  const verified = runSelfCheck({
    query: 'What is 125 * 48 and 20% of 450?',
    responseText: '125 * 48 equals 6000, and 20% of 450 is 90.',
    memories: [],
  });
  assert.equal(verified.overallStatus, 'verified');
  assert.equal(verified.calculatedChecks.length, 2);
  assert.ok(verified.calculatedChecks.every((c) => c.matchedInText));

  const compound = runSelfCheck({
    query: 'Calculate (125 * 48) + 20% of 450',
    responseText: '125 * 48 = 6000, 20% of 450 = 90, total = 6090.',
    memories: [],
  });
  assert.equal(compound.overallStatus, 'verified');
  assert.ok(compound.calculatedChecks.some((c) => c.expected === 6090 && c.matchedInText));

  const wrong = runSelfCheck({
    query: 'What is 125 * 48?',
    responseText: 'The answer is 5800.',
    memories: [],
  });
  assert.equal(wrong.overallStatus, 'contradiction_detected');
  assert.ok(wrong.uncertaintyNotice?.includes('Discrepancy') || wrong.uncertaintyNotice?.includes('mismatch'));
});

test('self-check detects contradictions against stored project decisions and preferences', () => {
  const memories = [
    makeMemory({
      id: 'mem-db',
      category: 'decision',
      title: 'Primary Database Architecture',
      content: 'Approved PostgreSQL for transactional integrity.',
    }),
  ];

  const report = runSelfCheck({
    query: 'Which database should I query?',
    responseText: 'You should store your primary relational tables in MongoDB.',
    memories,
  });

  assert.equal(report.overallStatus, 'contradiction_detected');
  assert.equal(report.memoryContradictions.length, 1);
  assert.equal(report.memoryContradictions[0].memoryId, 'mem-db');
});

test('memory engine supports semantic similarity, lexical search, revision history, and export', () => {
  assert.ok(Math.abs(cosineSimilarity([1, 0, 0], [1, 0, 0]) - 1) < 1e-6);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);

  const memA = makeMemory({
    id: 'm-a',
    category: 'project',
    title: 'Android Jetpack Compose UI',
    content: 'Use Material 3 clean surfaces with MVVM architecture.',
    embedding: [0.9, 0.1, 0.0],
  });
  const memB = makeMemory({
    id: 'm-b',
    category: 'preference',
    title: 'Language Preference',
    content: 'Prefer concise Hinglish explanations for quick tasks.',
    importance: 3,
    embedding: [0.1, 0.9, 0.0],
  });

  const recalled = retrieveRelevantMemories('Compose MVVM screen layout', [memA, memB], {
    queryEmbedding: [0.95, 0.05, 0.0],
    limit: 2,
  });
  assert.equal(recalled[0].item.id, 'm-a');
  assert.equal(recalled[0].matchType, 'semantic');

  const revised = applyMemoryCorrection(memA, 'Use Jetpack Compose with Clean Architecture + Room DB.', 'Added Room DB');
  assert.equal(revised.revisions.length, 1);
  assert.equal(revised.revisions[0].previousContent, 'Use Material 3 clean surfaces with MVVM architecture.');

  const exported = JSON.parse(exportMemoriesBundle([revised]));
  assert.equal(exported.count, 1);
  assert.equal(exported.memories[0].embedding, undefined);
});

test('resilience router handles provider failures, timeouts, model fallback, and response caching', async () => {
  const healthMap = createInitialProviderHealth();
  const cache = new ResponseCache(60_000);
  const routing = routeTask({
    query: 'Calculate 45 * 20',
    routerConfig: DEFAULT_ROUTER,
    permissions: DEFAULT_PERMISSIONS,
  });

  let callCount = 0;
  const result = await executeWithResilience({
    routing,
    routerConfig: DEFAULT_ROUTER,
    query: 'Calculate 45 * 20',
    memoryDigest: 'v1',
    cache,
    healthMap,
    invoker: async (model) => {
      callCount += 1;
      if (model === 'gemini-4-hydrogen') {
        throw new Error('503 Upstream Provider Unavailable');
      }
      if (model === 'gemini-3.1-flash-lite') {
        return { text: '45 * 20 = 900', inputTokens: 12, outputTokens: 8 };
      }
      throw new Error('Unexpected');
    },
  });

  assert.equal(result.modelUsed, 'gemini-3.1-flash-lite');
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.output.text, '45 * 20 = 900');
  assert.equal(healthMap['gemini-4-hydrogen'].status, 'offline');
  assert.equal(healthMap['gemini-3.1-flash-lite'].status, 'healthy');

  // Second identical call should serve from cache without invoking provider
  const cachedResult = await executeWithResilience({
    routing: { ...routing, selectedModel: 'gemini-3.1-flash-lite' },
    routerConfig: DEFAULT_ROUTER,
    query: 'Calculate 45 * 20',
    memoryDigest: 'v1',
    cache,
    healthMap,
    invoker: async () => {
      callCount += 1;
      return { text: 'Should not run', inputTokens: 1, outputTokens: 1 };
    },
  });
  assert.equal(cachedResult.cached, true);
  assert.equal(callCount, 3); // 2 retries on hydrogen + 1 flash-lite, cache hit added 0
});

test('resilience router handles network timeout and falls back to local deterministic engine', async () => {
  const healthMap = createInitialProviderHealth();
  const fastTimeoutRouter: RouterConfig = {
    ...DEFAULT_ROUTER,
    timeoutMs: 500,
    maxRetries: 0,
  };
  const routing = routeTask({
    query: 'What is 150 + 250?',
    routerConfig: fastTimeoutRouter,
    permissions: DEFAULT_PERMISSIONS,
  });

  const memories = [makeMemory({ id: 'm1', title: 'Goal', content: 'Build OMEGAX AI' })];

  const result = await executeWithResilience({
    routing,
    routerConfig: fastTimeoutRouter,
    query: 'What is 150 + 250?',
    memoryDigest: 'v1',
    healthMap,
    invoker: async (model) => {
      if (model !== 'local-deterministic') {
        await new Promise((r) => setTimeout(r, 700));
        return { text: 'Too slow', inputTokens: 5, outputTokens: 5 };
      }
      return runLocalDeterministicEngine({
        query: 'What is 150 + 250?',
        language: detectLanguage('What is 150 + 250?'),
        memories,
        reasonForFallback: 'Network timeout',
      });
    },
  });

  assert.equal(result.modelUsed, 'local-deterministic');
  assert.equal(result.fallbackUsed, true);
  assert.ok(result.output.text.includes('400'));
});

test('permission controls enforce search grounding gate', () => {
  const restrictedPerms: PermissionSettings = {
    ...DEFAULT_PERMISSIONS,
    webSearchGrounding: false,
  };
  const decision = routeTask({
    query: 'Run deep research on latest 2026 LLM benchmarks',
    forceDeepResearch: true,
    routerConfig: DEFAULT_ROUTER,
    permissions: restrictedPerms,
  });

  assert.equal(decision.category, 'deep_research');
  assert.equal(decision.useSearchGrounding, false);
});
