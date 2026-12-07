import { analyzeCodeQuality, detectCodeLanguage, parseStackTrace } from './codingEngine';
import { detectDecisionContradictions } from './decisionEngine';
import { checkCreativePromptSafety } from './creativeEngine';
import { detectUnsupportedDesktopGoal } from './computerUseEngine';
import { retrieveRelevantMemories } from './memoryEngine';
import { ProviderOutput, runLocalDeterministicEngine } from './routerResilience';
import { AttachmentInput, DocumentChunk, LanguageAnalysis, MemoryItem, TopicMastery } from './types';

export type UnifiedCapabilityId =
  | 'memory'
  | 'documents'
  | 'vision'
  | 'web_research'
  | 'coding'
  | 'voice'
  | 'agent'
  | 'creative'
  | 'decision'
  | 'computer_use'
  | 'education'
  | 'market'
  | 'calculations';

export interface UnifiedOrchestrationPlan {
  capabilities: UnifiedCapabilityId[];
  needsLiveResearch: boolean;
  needsDocumentRag: boolean;
  hasImageAttachments: boolean;
  hasDocumentAttachments: boolean;
  hasStackTrace: boolean;
  hasCodeSnippet: boolean;
  wantsDecisionFraming: boolean;
  wantsCreativeFraming: boolean;
  wantsComputerInspection: boolean;
  wantsEducationContext: boolean;
  wantsMarketContext: boolean;
  wantsAgentPlanning: boolean;
  desktopUnsupportedReason?: string | null;
}

export function planUnifiedOrchestration(params: {
  query: string;
  attachments?: Array<Pick<AttachmentInput, 'name' | 'mimeType' | 'sizeBytes'>>;
  hasStoredDocuments?: boolean;
  forceDeepResearch?: boolean;
}): UnifiedOrchestrationPlan {
  const query = params.query.trim();
  const atts = params.attachments ?? [];

  const hasImageAttachments = atts.some((a) => a.mimeType.startsWith('image/'));
  const hasDocumentAttachments = atts.some((a) => !a.mimeType.startsWith('image/'));

  const capabilities = new Set<UnifiedCapabilityId>(['memory']);

  const needsLiveResearch = Boolean(
    params.forceDeepResearch ||
      /\b(latest|current|today|today's|2025|2026|news|research|verify|fact check|citations|sources|benchmark|taaza|aaj ki news|search online|web search|live price|weather|score|stock price|nifty|sensex)\b/i.test(
        query
      )
  );
  if (needsLiveResearch) capabilities.add('web_research');

  const hasStackTrace =
    /Traceback \(most recent call last\)|^\s*at\s+.+\([^)]+:\d+(?::\d+)?\)|\b(?:TypeError|ReferenceError|SyntaxError|NullPointerException|Exception in thread)\b/m.test(
      query
    );

  const hasCodeSnippet =
    /```[\s\S]*```/.test(query) ||
    /\b(typescript|javascript|kotlin|python|rust|react|compose|sql|api|endpoint|bug|debug|refactor|function|class|algorithm|regex|gradle|docker|html|css|stack trace|unit test|compile|architecture)\b/i.test(
      query
    );

  if (hasStackTrace || hasCodeSnippet) capabilities.add('coding');

  const needsDocumentRag = Boolean(
    hasDocumentAttachments ||
      (params.hasStoredDocuments &&
        /\b(document|file|pdf|docx|xlsx|pptx|csv|uploaded|attached|report|spreadsheet|slide|summarize file|according to the file|page \d+)\b/i.test(
          query
        ))
  );
  if (needsDocumentRag || hasDocumentAttachments) capabilities.add('documents');

  if (
    hasImageAttachments ||
    /\b(image|photo|picture|screenshot|diagram|ocr|read text from image|tasveer|photo dekho|what is in this image)\b/i.test(
      query
    )
  ) {
    capabilities.add('vision');
  }

  const wantsDecisionFraming = /\b(decide|decision|trade-?off|pros and cons|compare|should i|choose between|roadmap|strategy|faisla|yojana|matrix)\b/i.test(
    query
  );
  if (wantsDecisionFraming) capabilities.add('decision');

  const wantsCreativeFraming = /\b(storyboard|script|story|poem|kahani|kavita|dialogue|tagline|slogan|screenplay|scene by scene|creative concept|generate image|video concept|music lyrics)\b/i.test(
    query
  );
  if (wantsCreativeFraming) capabilities.add('creative');

  const wantsComputerInspection = /\b(sandbox:\/\/|https?:\/\/|open website|inspect page|browser workflow|automate browser|click button|fill form|workspace file|\.omegax-workspace)\b/i.test(
    query
  );
  const desktopUnsupportedReason = detectUnsupportedDesktopGoal(query);
  if (wantsComputerInspection || desktopUnsupportedReason) {
    capabilities.add('computer_use');
  }

  const wantsEducationContext = /\b(tutor|teach me|explain like|study plan|quiz|syllabus|revision|mastery|samjhao|padhao|exam prep)\b/i.test(
    query
  );
  if (wantsEducationContext) capabilities.add('education');

  const wantsMarketContext = /\b(nse|bse|nifty|banknifty|sensex|indian stock|paper trade|watchlist|portfolio|rsi|sma|ema|share market)\b/i.test(
    query
  );
  if (wantsMarketContext) capabilities.add('market');

  const wantsAgentPlanning = /\b(step by step workflow|multi-step task|automate|schedule and save|plan and execute)\b/i.test(
    query
  );
  if (wantsAgentPlanning) capabilities.add('agent');

  if (
    /\d+\s*[+\-*/^%×÷]\s*\d+/.test(query) ||
    /\b(calculate|solve|equation|percentage|emi|compound interest|hisab|ganit|budget|kharch)\b/i.test(query)
  ) {
    capabilities.add('calculations');
  }

  return {
    capabilities: Array.from(capabilities),
    needsLiveResearch,
    needsDocumentRag,
    hasImageAttachments,
    hasDocumentAttachments,
    hasStackTrace,
    hasCodeSnippet,
    wantsDecisionFraming,
    wantsCreativeFraming,
    wantsComputerInspection,
    wantsEducationContext,
    wantsMarketContext,
    wantsAgentPlanning,
    desktopUnsupportedReason,
  };
}

export interface UnifiedTaskRecord {
  requestId: string;
  sessionId: string;
  status: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';
  startedAt: string;
  updatedAt: string;
  controller: AbortController;
}

export class UnifiedTaskRegistry {
  private tasks = new Map<string, UnifiedTaskRecord>();
  private maxConcurrentPerSession: number;
  private maxGlobalConcurrent: number;

  constructor(maxConcurrentPerSession = 2, maxGlobalConcurrent = 12) {
    this.maxConcurrentPerSession = maxConcurrentPerSession;
    this.maxGlobalConcurrent = maxGlobalConcurrent;
  }

  register(sessionId: string, requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`): {
    allowed: boolean;
    reason?: string;
    record?: UnifiedTaskRecord;
  } {
    this.pruneCompleted();
    const active = Array.from(this.tasks.values()).filter(
      (t) => t.status === 'queued' || t.status === 'running'
    );
    if (active.length >= this.maxGlobalConcurrent) {
      return { allowed: false, reason: 'Concurrent execution capacity reached. Please wait a moment.' };
    }
    const sessionActive = active.filter((t) => t.sessionId === sessionId);
    if (sessionActive.length >= this.maxConcurrentPerSession) {
      return {
        allowed: false,
        reason: 'Another request is already running in this conversation. Wait or cancel it first.',
      };
    }

    const now = new Date().toISOString();
    const record: UnifiedTaskRecord = {
      requestId,
      sessionId,
      status: 'running',
      startedAt: now,
      updatedAt: now,
      controller: new AbortController(),
    };
    this.tasks.set(requestId, record);
    return { allowed: true, record };
  }

  cancelBySession(sessionId: string): number {
    let cancelled = 0;
    const now = new Date().toISOString();
    for (const task of this.tasks.values()) {
      if (task.sessionId === sessionId && (task.status === 'queued' || task.status === 'running')) {
        task.status = 'cancelled';
        task.updatedAt = now;
        task.controller.abort();
        cancelled += 1;
      }
    }
    return cancelled;
  }

  cancelByRequestId(requestId: string): boolean {
    const task = this.tasks.get(requestId);
    if (!task || (task.status !== 'queued' && task.status !== 'running')) {
      return false;
    }
    task.status = 'cancelled';
    task.updatedAt = new Date().toISOString();
    task.controller.abort();
    return true;
  }

  complete(requestId: string): void {
    const task = this.tasks.get(requestId);
    if (task && task.status === 'running') {
      task.status = 'completed';
      task.updatedAt = new Date().toISOString();
    }
  }

  fail(requestId: string): void {
    const task = this.tasks.get(requestId);
    if (task && task.status === 'running') {
      task.status = 'failed';
      task.updatedAt = new Date().toISOString();
    }
  }

  listActive(): Array<Pick<UnifiedTaskRecord, 'requestId' | 'sessionId' | 'status' | 'startedAt'>> {
    return Array.from(this.tasks.values())
      .filter((t) => t.status === 'queued' || t.status === 'running')
      .map(({ requestId, sessionId, status, startedAt }) => ({
        requestId,
        sessionId,
        status,
        startedAt,
      }));
  }

  private pruneCompleted(): void {
    if (this.tasks.size <= 50) return;
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [id, task] of this.tasks.entries()) {
      if (task.status !== 'running' && task.status !== 'queued' && Date.parse(task.updatedAt) < cutoff) {
        this.tasks.delete(id);
      }
    }
  }
}

export function buildPreInferenceContextBlock(params: {
  query: string;
  plan: UnifiedOrchestrationPlan;
  parsedDocumentsText: string[];
  retrievedDocChunks: Array<{ documentName: string; chunk: DocumentChunk; score: number }>;
  recalledMemories: MemoryItem[];
  topicMastery?: TopicMastery[];
  marketWatchlist?: string[];
  marketCashInr?: number;
  sandboxPreviewNote?: string;
}): string {
  const sections: string[] = [];

  if (params.parsedDocumentsText.length > 0) {
    sections.push(`Uploaded Attachment Extracted Content:\n${params.parsedDocumentsText.join('\n\n')}`);
  }

  if (params.retrievedDocChunks.length > 0) {
    const chunkLines = params.retrievedDocChunks.map(
      (c) => `[${c.documentName}, Page ${c.chunk.page} · ${c.chunk.heading}]\n${c.chunk.text}`
    );
    sections.push(`Relevant Document Evidence:\n${chunkLines.join('\n\n')}`);
  }

  if (params.plan.hasStackTrace) {
    const trace = parseStackTrace(params.query);
    sections.push(
      `Stack Trace Static Analysis (${trace.runtime}):\nError: ${trace.errorType}: ${trace.message}\nRoot Cause Hint: ${trace.rootCauseHint}\nSuggested Checks:\n- ${trace.suggestedFixSteps.join('\n- ')}`
    );
  } else if (params.plan.hasCodeSnippet) {
    const codeBlockMatch = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/.exec(params.query);
    if (codeBlockMatch?.[2]) {
      const extHint = codeBlockMatch[1] ? `snippet.${codeBlockMatch[1]}` : 'snippet.ts';
      const lang = detectCodeLanguage(extHint, codeBlockMatch[2]);
      const findings = analyzeCodeQuality(extHint, codeBlockMatch[2]);
      if (findings.length > 0) {
        sections.push(
          `Static Code Quality Findings (${lang}):\n${findings
            .map((f) => `- [${f.severity.toUpperCase()}] ${f.title}: ${f.suggestion}`)
            .join('\n')}`
        );
      }
    }
  }

  if (params.plan.wantsDecisionFraming) {
    const check = detectDecisionContradictions({
      question: params.query,
      constraints: [],
      memoryHints: params.recalledMemories.map((m) => m.content),
    });
    if (check.contradictions.length > 0 || check.missingInformation.length > 0) {
      sections.push(
        `Decision Pre-Check:\n${[
          ...check.contradictions.map((c) => `- Constraint Conflict: ${c}`),
          ...check.missingInformation.map((m) => `- Missing Context: ${m}`),
        ].join('\n')}`
      );
    }
  }

  if (params.plan.wantsCreativeFraming) {
    const safety = checkCreativePromptSafety(params.query);
    if (!safety.allowed) {
      sections.push(`Creative Guardrail Notice: ${safety.reason}`);
    }
  }

  if (params.plan.desktopUnsupportedReason) {
    sections.push(`Runtime Environment Boundary: ${params.plan.desktopUnsupportedReason}`);
  }

  if (params.sandboxPreviewNote) {
    sections.push(`Live Browser Inspection Summary:\n${params.sandboxPreviewNote}`);
  }

  if (params.plan.wantsEducationContext && params.topicMastery && params.topicMastery.length > 0) {
    const masteryLines = params.topicMastery
      .slice(0, 5)
      .map((t) => `- ${t.subject} / ${t.topic}: ${t.masteryScore}% mastery`);
    sections.push(`Learner Progress Context:\n${masteryLines.join('\n')}`);
  }

  if (params.plan.wantsMarketContext && params.marketWatchlist?.length) {
    sections.push(
      `Paper Portfolio Context (Simulated Only): Watchlist [${params.marketWatchlist.join(', ')}]${typeof params.marketCashInr === 'number' ? `, Cash Balance ₹${params.marketCashInr.toLocaleString('en-IN')}` : ''}. Never fabricate live NSE/BSE prices.`
    );
  }

  return sections.join('\n\n');
}

export function buildUnifiedLocalFallbackResponse(params: {
  query: string;
  language: LanguageAnalysis;
  memories: MemoryItem[];
  plan: UnifiedOrchestrationPlan;
  parsedDocumentsText?: string[];
  retrievedDocChunks?: Array<{ documentName: string; chunk: DocumentChunk; score: number }>;
  reasonForFallback?: string;
}): ProviderOutput {
  const base = runLocalDeterministicEngine({
    query: params.query,
    language: params.language,
    memories: params.memories,
    reasonForFallback: params.reasonForFallback,
  });

  const extraSections: string[] = [];

  if (params.parsedDocumentsText && params.parsedDocumentsText.length > 0) {
    extraSections.push(
      `### Extracted Document Content\n${params.parsedDocumentsText.map((t) => t.slice(0, 1200)).join('\n\n')}`
    );
  }

  if (params.retrievedDocChunks && params.retrievedDocChunks.length > 0) {
    extraSections.push(
      `### Relevant Document Excerpts\n${params.retrievedDocChunks
        .slice(0, 3)
        .map((c) => `- **${c.documentName}** (Page ${c.chunk.page}): ${c.chunk.text.slice(0, 320)}`)
        .join('\n')}`
    );
  }

  if (params.plan.hasStackTrace) {
    const trace = parseStackTrace(params.query);
    extraSections.push(
      `### Stack Trace Diagnosis (${trace.runtime})\n- **Error:** \`${trace.errorType}: ${trace.message}\`\n- **Likely Cause:** ${trace.rootCauseHint}\n- **Next Checks:**\n${trace.suggestedFixSteps
        .map((s) => `  - ${s}`)
        .join('\n')}`
    );
  }

  if (params.plan.desktopUnsupportedReason) {
    extraSections.push(`### Environment Boundary\n${params.plan.desktopUnsupportedReason}`);
  }

  if (params.plan.wantsDecisionFraming) {
    const check = detectDecisionContradictions({
      question: params.query,
      constraints: [],
      memoryHints: params.memories.map((m) => m.content),
    });
    const decisionLines = [
      '### Structured Decision Framework',
      '- **Step 1 — Clarify Objective & Constraints:** Define measurable success criteria, budget, and timeline.',
      '- **Step 2 — Compare Alternatives:** Score options across accuracy, cost, speed, and operational risk.',
      ...(check.contradictions.length > 0
        ? [`- **Constraint Conflicts Detected:** ${check.contradictions.join('; ')}`]
        : []),
      ...(check.missingInformation.length > 0
        ? [`- **Missing Information to Verify:** ${check.missingInformation.join('; ')}`]
        : []),
    ];
    extraSections.push(decisionLines.join('\n'));
  }

  if (params.plan.hasCodeSnippet && !params.plan.hasStackTrace) {
    extraSections.push(
      `### Engineering Review Checklist\n- Verify edge-case inputs, async error propagation, and clean resource cleanup.\n- Keep secrets strictly in server-side environment variables and run unit tests before deployment.\n- For full AI code synthesis, open **Coding Studio** inside Settings or retry once cloud quota refreshes.`
    );
  }

  if (params.plan.wantsMarketContext) {
    extraSections.push(
      `### Market Analysis Boundary\nTo prevent fabricating live NSE/BSE prices or financial figures while cloud synthesis is throttled, use the **Market & Paper Trade** studio for deterministic technical indicators (SMA, EMA, RSI, drawdown) and simulated INR paper trading.`
    );
  }

  if (params.plan.wantsEducationContext) {
    extraSections.push(
      `### Study & Tutoring Guidance\nBreak this topic into: (1) core definition, (2) underlying principle or formula, (3) one concrete everyday example, and (4) self-test questions. You can also use **Education Tutor** in Quick Access for tracked mastery and study schedules.`
    );
  }

  if (extraSections.length === 0) {
    return base;
  }

  const recalled = retrieveRelevantMemories(params.query, params.memories, { limit: 3 });
  const cleanedBase =
    recalled.length === 0 && !base.text.includes('Computed Result') && !base.text.includes('Verified Local Calculations')
      ? params.reasonForFallback
        ? `Note: Cloud synthesis is temporarily rate-limited (${params.reasonForFallback}). Here is the verified structured response:`
        : ''
      : base.text;

  const text = [cleanedBase, ...extraSections].filter(Boolean).join('\n\n');
  return {
    text,
    inputTokens: base.inputTokens,
    outputTokens: Math.ceil(text.length / 4),
  };
}
