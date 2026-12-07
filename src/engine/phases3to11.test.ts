import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  detectSensitiveContent,
  findDuplicateOrConflict,
  mapCategoryToLayer,
  retrieveRelevantMemories,
} from './memoryEngine';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  extractCodeSymbols,
  resolveSafeWorkspacePath,
  scanSourceContent,
} from './securityCrypto';
import {
  evaluateResearchSources,
  generateSubQueries,
  selectResearchMode,
} from './researchEngine';
import { parseVoiceCommand } from './voiceEngine';
import {
  chunkDocumentText,
  extractCsvOrMarkdownTables,
  retrieveDocumentChunks,
  validateDocumentUpload,
} from './documentEngine';
import { buildAgentPlan, isToolPermitted } from './agentEngine';
import {
  getTopicsNeedingRevision,
  gradeQuizSubmission,
  updateTopicMastery,
} from './educationEngine';
import {
  calculateEMA,
  calculateMaxDrawdownPct,
  calculateRSI,
  calculateSMA,
  computePortfolioSummary,
  executePaperOrder,
} from './marketEngine';
import { MemoryItem, PaperPortfolioState, PermissionSettings } from './types';

test('Phase 3: multi-layer memory mapping, project isolation, duplicate/conflict, sensitive detection & AES-256-GCM encryption', () => {
  assert.equal(mapCategoryToLayer('preference'), 'long_term');
  assert.equal(mapCategoryToLayer('project'), 'project');
  assert.equal(mapCategoryToLayer('knowledge'), 'knowledge');
  assert.equal(mapCategoryToLayer('summary'), 'episodic');

  const sensitive = detectSensitiveContent('My secret password=supersecret123 and PAN ABCDE1234F');
  assert.equal(sensitive.sensitive, true);
  assert.ok(sensitive.reasons.length >= 2);

  const cipher = encryptSensitiveText('Confidential project key');
  assert.notEqual(cipher, 'Confidential project key');
  assert.equal(decryptSensitiveText(cipher), 'Confidential project key');

  const existing: MemoryItem[] = [
    {
      id: 'm1',
      layer: 'project',
      projectId: 'proj-alpha',
      category: 'project',
      title: 'Backend Stack',
      content: 'Use PostgreSQL and Express',
      tags: ['db'],
      importance: 5,
      approved: true,
      revisions: [],
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
    {
      id: 'm2',
      layer: 'project',
      projectId: 'proj-beta',
      category: 'project',
      title: 'Backend Stack',
      content: 'Use SQLite locally',
      tags: ['db'],
      importance: 4,
      approved: true,
      revisions: [],
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
  ];

  // Project isolation
  const alphaHits = retrieveRelevantMemories('Backend Stack', existing, { projectId: 'proj-alpha' });
  assert.equal(alphaHits.length, 1);
  assert.equal(alphaHits[0].item.id, 'm1');

  // Duplicate & conflict detection
  const dup = findDuplicateOrConflict(
    { title: 'Backend Stack', content: 'Use PostgreSQL and Express', category: 'project', projectId: 'proj-alpha' },
    existing
  );
  assert.equal(dup.duplicateOf?.id, 'm1');

  const conflict = findDuplicateOrConflict(
    { title: 'Backend Stack', content: 'Use MongoDB instead', category: 'project', projectId: 'proj-alpha' },
    existing
  );
  assert.equal(conflict.conflictWith?.id, 'm1');
});

test('Phase 4: research mode selection, multi-query decomposition, and echo source detection', () => {
  const mode = selectResearchMode('Compare Kotlin Multiplatform vs Flutter benchmarks');
  assert.equal(mode, 'comparative');
  const queries = generateSubQueries('Kotlin Multiplatform vs Flutter', mode);
  assert.equal(queries.length, 3);

  const sources = evaluateResearchSources([
    { title: 'Official Kotlin Multiplatform Docs', url: 'https://kotlinlang.org/docs/multiplatform.html' },
    { title: 'Mobile Framework Summary 2026', url: 'https://blog-a.example.com/post1' },
    { title: 'Mobile Framework Summary 2026', url: 'https://blog-b.example.com/post2' },
  ]);
  assert.equal(sources[0].tier, 'primary');
  assert.ok(sources.some((s) => s.tier === 'echo'));
});

test('Phase 5: smart voice command parsing enforces confirmation on reminders', () => {
  const nav = parseVoiceCommand('Open memory');
  assert.equal(nav.command, 'open_screen');
  assert.equal(nav.targetScreen, 'memory');
  assert.equal(nav.requiresConfirmation, false);

  const rem = parseVoiceCommand('Remind me to review NSE NIFTY report tomorrow');
  assert.equal(rem.command, 'set_reminder');
  assert.equal(rem.requiresConfirmation, true);

  const stop = parseVoiceCommand('Stop speaking');
  assert.equal(stop.command, 'stop_speaking');
});

test('Phase 6: document validation blocks macros, parses CSV tables, chunks pages, and retrieves citations', () => {
  const blocked = validateDocumentUpload({ name: 'invoice.xlsm', sizeBytes: 1024 });
  assert.equal(blocked.valid, false);

  const allowed = validateDocumentUpload({ name: 'financials.csv', sizeBytes: 2048 });
  assert.equal(allowed.valid, true);
  assert.equal(allowed.category, 'spreadsheet');

  const csvText = 'Symbol,Price,PE\nTCS,3950,28.5\nINFY,1820,24.1';
  const tables = extractCsvOrMarkdownTables(csvText, 'financials.csv');
  assert.equal(tables.length, 1);
  assert.equal(tables[0].rows.length, 2);

  const docText = '--- Page 1 ---\n# Revenue\nRevenue grew 14% YoY.\n--- Page 2 ---\n# Risks\nCurrency volatility remains.';
  const chunks = chunkDocumentText(docText, 200);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[1].page, 2);

  const hits = retrieveDocumentChunks('Currency volatility', [
    {
      id: 'd1',
      name: 'annual.txt',
      mimeType: 'text/plain',
      sizeBytes: 200,
      category: 'text',
      pageCount: 2,
      extractedText: docText,
      chunks,
      tables: [],
      summary: 'Annual report',
      createdAt: '2026-12-05T00:00:00Z',
    },
  ]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].chunk.page, 2);
});

test('Phase 7: autonomous agent planner builds permissioned plans and requires approval for memory writes', () => {
  const plan = buildAgentPlan('Research 2026 edge AI and save summary to memory', true);
  assert.equal(plan.status, 'awaiting_approval');
  assert.ok(plan.steps.some((s) => s.tool === 'create_memory_note' && s.requiresApproval));

  const perms: PermissionSettings = {
    webSearchGrounding: false,
    memoryEnabled: true,
    memoryAutoSuggest: true,
    voiceTranscription: true,
    textToSpeech: true,
    documentAnalysis: true,
    agentExecution: true,
    requireConfirmForDestructiveMemory: true,
  };
  assert.equal(isToolPermitted('web_search', perms).allowed, false);
  assert.equal(isToolPermitted('calculate', perms).allowed, true);
});

test('Phase 8 & 10: workspace confinement blocks traversal/env and static scanner detects unsafe patterns', () => {
  const base = path.resolve('/app/applet');
  assert.throws(() => resolveSafeWorkspacePath(base, '../etc/passwd'));
  assert.throws(() => resolveSafeWorkspacePath(base, '.env'));
  assert.ok(resolveSafeWorkspacePath(base, 'src/App.tsx').endsWith(path.join('src', 'App.tsx')));

  const badCode = 'const key = "AIzaSyDummyKeyValue1234567890123456789012"; eval("1+1");';
  const findings = scanSourceContent('src/components/Demo.tsx', badCode);
  assert.equal(findings.length, 2);
  assert.equal(extractCodeSymbols('export async function solveMath() {}').length, 1);
});

test('Phase 9: education quiz grading and spaced repetition mastery scheduling', () => {
  const grade = gradeQuizSubmission(
    [
      {
        id: 'q1',
        question: '2 + 2 = ?',
        options: ['3', '4', '5', '6'],
        correctIndex: 1,
        explanation: 'Basic addition.',
        topic: 'Arithmetic',
      },
      {
        id: 'q2',
        question: 'Capital of India?',
        options: ['Mumbai', 'New Delhi', 'Chennai', 'Kolkata'],
        correctIndex: 1,
        explanation: 'New Delhi is the capital.',
        topic: 'Geography',
      },
    ],
    { q1: 1, q2: 0 }
  );
  assert.equal(grade.scorePct, 50);
  assert.equal(grade.mistakes.length, 1);

  const updated = updateTopicMastery(undefined, {
    subject: 'Math',
    topic: 'Quadratic Equations',
    scorePct: 90,
    nowIso: '2026-12-05T00:00:00.000Z',
  });
  assert.equal(updated.intervalDays, 3);
  const due = getTopicsNeedingRevision([updated], '2026-12-09T00:00:00.000Z');
  assert.equal(due.length, 1);
});

test('Phase 11: market technical indicators and simulated INR paper trading accounting', () => {
  const prices = [100, 102, 101, 105, 108, 107, 110, 112, 111, 115, 114, 118, 120, 119, 122];
  assert.equal(calculateSMA(prices, 5), 118.6);
  assert.ok((calculateEMA(prices, 12) ?? 0) > 110);
  assert.ok((calculateRSI(prices, 14) ?? 0) > 60);
  assert.ok(calculateMaxDrawdownPct([100, 120, 90, 110]) === 25);

  const initial: PaperPortfolioState = {
    initialCapitalInr: 100000,
    cashBalanceInr: 100000,
    positions: [],
    orders: [],
    watchlist: ['TCS', 'INFY'],
  };

  const bought = executePaperOrder(initial, {
    symbol: 'TCS',
    exchange: 'NSE',
    side: 'BUY',
    quantity: 10,
    priceInr: 4000,
  });
  assert.equal(bought.portfolio.cashBalanceInr, 60000);
  assert.equal(bought.order.simulated, true);

  // Oversell blocked
  assert.throws(() =>
    executePaperOrder(bought.portfolio, {
      symbol: 'TCS',
      exchange: 'NSE',
      side: 'SELL',
      quantity: 20,
      priceInr: 4100,
    })
  );

  // Insufficient funds blocked
  assert.throws(() =>
    executePaperOrder(bought.portfolio, {
      symbol: 'INFY',
      exchange: 'NSE',
      side: 'BUY',
      quantity: 100,
      priceInr: 1800,
    })
  );

  const summary = computePortfolioSummary(bought.portfolio);
  assert.equal(summary.totalEquityInr, 100000);
});
