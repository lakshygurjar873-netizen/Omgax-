import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { detectLanguage } from './src/engine/languageDetector';
import {
  applyMemoryCorrection,
  buildConversationContext,
  detectMemorySaveCandidate,
  detectSensitiveContent,
  enforceMemoryRetentionPolicy,
  exportMemoriesBundle,
  findDuplicateOrConflict,
  mapCategoryToLayer,
  redactSecretsFromText,
  resolveConversationalReferences,
  retrieveRelevantMemories,
} from './src/engine/memoryEngine';
import {
  ResponseCache,
  createInitialProviderHealth,
  executeWithResilience,
  runLocalDeterministicEngine,
  shouldSkipEmbeddingLookup,
} from './src/engine/routerResilience';
import {
  SlidingWindowRateLimiter,
  decryptSensitiveText,
  encryptSensitiveText,
  timingSafeTokenMatch,
} from './src/engine/securityCrypto';
import { runSelfCheck } from './src/engine/selfCheck';
import { routeTask } from './src/engine/taskRouter';
import {
  chunkDocumentText,
  computeSimpleContentHash,
  retrieveDocumentChunks,
  validateDocumentUpload,
} from './src/engine/documentEngine';
import {
  UnifiedTaskRegistry,
  buildPreInferenceContextBlock,
  buildUnifiedLocalFallbackResponse,
  planUnifiedOrchestration,
} from './src/engine/unifiedOrchestrator';
import {
  AttachmentInput,
  ChatMessage,
  ChatSession,
  DocumentRecord,
  FeedbackEntry,
  MemoryCategory,
  MemoryItem,
  MemoryLayer,
  ModelId,
  PermissionSettings,
  ReasoningStage,
  RouterConfig,
  SecurityThreatEvent,
  VoicePreset,
} from './src/engine/types';
import { ComputerSessionManager } from './src/server/computerRuntime';
import { parseUploadedDocumentBuffer } from './src/server/documentFiles';
import {
  discoverAvailableModels,
  formatReadableGeminiError,
  generateTextEmbedding,
  hasGeminiKey,
  invokeGeminiChat,
  runDeepResearchQuery,
  summarizeMemoryCandidate,
  synthesizeSpeechBase64,
  transcribeAudioBase64,
} from './src/server/geminiService';
import {
  classifyTemporalIntent,
  gatherPreInferenceWebContext,
  runLiveWebResearchFallback,
} from './src/server/liveWebSearch';
import { registerPhaseRoutes } from './src/server/phaseRoutes';
import { omegaxStore } from './src/server/store';

const PORT = 3000;
const responseCache = new ResponseCache(5 * 60 * 1000);
const apiRateLimiter = new SlidingWindowRateLimiter();
const taskRegistry = new UnifiedTaskRegistry(2, 12);
const diagnosticComputerManager = new ComputerSessionManager(process.cwd());

function recordSecurityThreat(params: {
  severity: SecurityThreatEvent['severity'];
  category: SecurityThreatEvent['category'];
  source: string;
  detail: string;
  blocked: boolean;
}) {
  const state = omegaxStore.getState();
  const event: SecurityThreatEvent = {
    id: `threat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...params,
  };
  state.securityThreats = [event, ...(state.securityThreats ?? [])].slice(0, 120);
  omegaxStore.addAuditLog({
    action: 'security_threat',
    actor: 'system_router',
    status: params.blocked ? 'blocked' : 'allowed',
    detail: `[${params.category}] ${params.detail}`,
  });
}

function presentMemoryForClient(item: MemoryItem): MemoryItem {
  if (!item.encrypted) return item;
  return {
    ...item,
    content: decryptSensitiveText(item.content),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  // V10 Security Headers (preserve iframe embedding compatibility for AI Studio preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    next();
  });

  // V10 Rate Limiting, Origin Check & Optional Bearer Token Guard for /api/*
  app.use('/api', (req, res, next) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'local';
    const isHeavy = /\/(chat|research|documents\/upload|vision\/analyze|decisions\/analyze|creative\/generate)/.test(
      req.path
    );
    const limitResult = apiRateLimiter.check(
      `${clientIp}:${isHeavy ? 'heavy' : 'std'}`,
      isHeavy ? 40 : 200,
      60 * 1000
    );
    res.setHeader('X-RateLimit-Remaining', String(limitResult.remaining));
    if (!limitResult.allowed) {
      recordSecurityThreat({
        severity: 'medium',
        category: 'rate_limit',
        source: clientIp,
        detail: `Rate limit exceeded on ${req.method} /api${req.path}`,
        blocked: true,
      });
      res.status(429).json({
        error: `Rate limit exceeded. Retry in ${Math.ceil(limitResult.retryAfterMs / 1000)}s.`,
      });
      return;
    }

    // Mutating request Origin check (allow same-host, localhost, and AI Studio preview domains)
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin) {
      try {
        const originUrl = new URL(req.headers.origin);
        const hostHeader = req.headers.host ?? '';
        const trustedOrigin =
          originUrl.host === hostHeader ||
          originUrl.hostname === 'localhost' ||
          originUrl.hostname === '127.0.0.1' ||
          originUrl.hostname.endsWith('.googleusercontent.com') ||
          originUrl.hostname.endsWith('.run.app') ||
          originUrl.hostname.endsWith('.google.com');
        if (!trustedOrigin) {
          recordSecurityThreat({
            severity: 'high',
            category: 'origin_violation',
            source: req.headers.origin,
            detail: `Blocked untrusted cross-origin ${req.method} to /api${req.path}`,
            blocked: true,
          });
          res.status(403).json({ error: 'Cross-origin mutation blocked by origin guard.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Malformed Origin header rejected.' });
        return;
      }
    }

    // Optional server API token guard when explicitly configured in environment
    const configuredToken = process.env.OMEGAX_API_TOKEN?.trim();
    if (configuredToken) {
      const authHeader = req.headers.authorization;
      const provided = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
      if (!timingSafeTokenMatch(provided, configuredToken)) {
        recordSecurityThreat({
          severity: 'high',
          category: 'auth_failure',
          source: clientIp,
          detail: `Invalid or missing API bearer token on ${req.method} /api${req.path}`,
          blocked: true,
        });
        res.status(401).json({ error: 'Unauthorized: valid API bearer token required.' });
        return;
      }
    }

    next();
  });

  // Health & full initial state
  app.get('/api/state', (_req, res) => {
    const state = omegaxStore.getState();
    res.json({
      ...state,
      memories: state.memories.map(presentMemoryForClient),
      hasApiKey: hasGeminiKey(),
    });
  });

  // Create new session
  app.post('/api/sessions', (req, res) => {
    const title = typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 80)
      : 'New Intelligence Session';
    const now = new Date().toISOString();
    const session: ChatSession = {
      id: `session-${Date.now()}`,
      title,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    const state = omegaxStore.getState();
    state.sessions = [session, ...state.sessions];
    omegaxStore.save();
    res.json(session);
  });

  app.delete('/api/sessions/:id', (req, res) => {
    const state = omegaxStore.getState();
    state.sessions = state.sessions.filter((s) => s.id !== req.params.id);
    if (state.sessions.length === 0) {
      const now = new Date().toISOString();
      state.sessions = [
        {
          id: `session-${Date.now()}`,
          title: 'OMEGAX Intelligence Workspace',
          createdAt: now,
          updatedAt: now,
          messages: [],
        },
      ];
    }
    omegaxStore.save();
    res.json({ sessions: state.sessions });
  });

  // Cancel active chat inference by sessionId or requestId
  app.post('/api/chat/cancel', (req, res) => {
    const { sessionId, requestId } = req.body as { sessionId?: string; requestId?: string };
    let cancelledCount = 0;
    if (requestId && typeof requestId === 'string') {
      if (taskRegistry.cancelByRequestId(requestId)) cancelledCount += 1;
    }
    if (sessionId && typeof sessionId === 'string') {
      cancelledCount += taskRegistry.cancelBySession(sessionId);
    }
    res.json({ ok: true, cancelledCount });
  });

  // Protected Live Model Catalog Discovery (via SDK ListModels v1 & v1beta)
  app.get('/api/diagnostics/models', async (_req, res) => {
    try {
      const catalog = await discoverAvailableModels(true);
      res.json({
        checkedAt: new Date().toISOString(),
        hasGeminiKey: hasGeminiKey(),
        v1Count: catalog.v1.length,
        v1betaCount: catalog.v1beta.length,
        transcriptionCandidates: catalog.transcriptionCandidates,
        v1: catalog.v1,
        v1beta: catalog.v1beta,
      });
    } catch (err) {
      res.status(500).json({ error: formatReadableGeminiError(err, 'Unable to list Gemini models.') });
    }
  });

  // Protected Live Reliability Audit across all internal OMEGAX intelligence modules
  app.get('/api/diagnostics/audit', async (_req, res) => {
    const state = omegaxStore.getState();
    const geminiConfigured = hasGeminiKey();
    const primaryHealth = state.providerHealth['gemini-4-hydrogen'];
    const fastHealth = state.providerHealth['gemini-3.1-flash-lite'];
    const localHealth = state.providerHealth['local-deterministic'];
    const computerCaps = await diagnosticComputerManager.getCapabilities();

    const geminiQuotaOrErr = primaryHealth?.lastError || fastHealth?.lastError;
    const llmStatus: 'healthy' | 'degraded' | 'unavailable' = !geminiConfigured
      ? 'unavailable'
      : primaryHealth?.status === 'offline' || Boolean(geminiQuotaOrErr && primaryHealth.failures > 0)
        ? 'degraded'
        : 'healthy';

    const modules = [
      {
        id: 'core_brain_router',
        name: 'Core Brain & Task Router',
        status: localHealth?.status === 'healthy' ? llmStatus : 'degraded',
        detail: !geminiConfigured
          ? 'GEMINI_API_KEY missing; running Local Deterministic Engine only.'
          : geminiQuotaOrErr && primaryHealth.failures > 0
            ? `Cloud provider degraded (${geminiQuotaOrErr}); automatic fallback active.`
            : `Auto-routing active across ${Object.keys(state.providerHealth).length} providers (${state.routerConfig.offlineMode ? 'Offline mode' : 'Cloud + Local'}).`,
      },
      {
        id: 'memory_brain',
        name: '5-Layer Memory & Encryption',
        status: state.permissions.memoryEnabled ? 'healthy' : 'degraded',
        detail: `${state.memories.length} memory record(s) across ${state.memoryProjects?.length ?? 0} project(s). Retrieval ${state.permissions.memoryEnabled ? 'enabled' : 'paused by permission'}.`,
      },
      {
        id: 'web_research',
        name: 'Web Research & Grounding',
        status: !state.permissions.webSearchGrounding
          ? 'degraded'
          : !geminiConfigured
            ? 'unavailable'
            : llmStatus,
        detail: !state.permissions.webSearchGrounding
          ? 'Disabled by security permissions.'
          : !geminiConfigured
            ? 'Requires GEMINI_API_KEY for live Google Search grounding.'
            : `${state.researchHistory?.length ?? 0} research brief(s) recorded; automatic search grounding ready.`,
      },
      {
        id: 'document_intelligence',
        name: 'Document Intelligence Engine',
        status: state.permissions.documentAnalysis ? 'healthy' : 'degraded',
        detail: `${state.documents?.length ?? 0} indexed document(s). Local parsers active for PDF/DOCX/XLSX/PPTX/CSV/TXT/MD/JSON + magic-byte/XXE guard.`,
      },
      {
        id: 'vision_studio',
        name: 'Computer Vision & OCR',
        status: !state.permissions.visionAnalysis
          ? 'degraded'
          : !geminiConfigured
            ? 'unavailable'
            : llmStatus,
        detail: !geminiConfigured
          ? 'Requires GEMINI_API_KEY for multimodal image inspection.'
          : `${state.visionHistory?.length ?? 0} visual analysis record(s) stored.`,
      },
      {
        id: 'voice_studio',
        name: 'Voice Transcription & TTS',
        status:
          !state.permissions.voiceTranscription && !state.permissions.textToSpeech
            ? 'degraded'
            : !geminiConfigured
              ? 'unavailable'
              : llmStatus,
        detail: !geminiConfigured
          ? 'Requires GEMINI_API_KEY for Gemini 3.5 Transcribe & 3.8 Flash Lite TTS.'
          : `Voice preferences: ${state.voicePreferences?.voice ?? 'Kore'}, ${state.voiceHistory?.length ?? 0} turn(s) logged.`,
      },
      {
        id: 'coding_assistant',
        name: 'Coding Intelligence Engine',
        status: 'healthy',
        detail: `Static analyzer, stack-trace parser, 9-language symbol extractor, and ${state.codeChanges?.length ?? 0} logged code revision(s) operational.`,
      },
      {
        id: 'agent_workflows',
        name: 'Autonomous Agent & Workflows',
        status: state.permissions.agentExecution ? 'healthy' : 'degraded',
        detail: `${state.workflows?.length ?? 0} workflow template(s), ${state.agentTasks?.length ?? 0} task(s). Approval gates enforced for external/destructive steps.`,
      },
      {
        id: 'decision_lab',
        name: 'Decision Intelligence Lab',
        status: 'healthy',
        detail: `Weighted criteria matrix & scenario engine ready (${state.decisions?.length ?? 0} saved analysis records).`,
      },
      {
        id: 'creative_studio',
        name: 'Creative Studio & Media Pipeline',
        status: !geminiConfigured ? 'degraded' : llmStatus,
        detail: `${state.creativeProjects?.length ?? 0} project(s). Local SRT/PPTX builder ready; AI image/video/music requires billing-enabled GEMINI_API_KEY.`,
      },
      {
        id: 'computer_use',
        name: 'Browser & Workspace Automation',
        status: state.computerEmergencyStopped
          ? 'degraded'
          : computerCaps.browserAutomationSupported
            ? 'healthy'
            : 'unavailable',
        detail: state.computerEmergencyStopped
          ? 'Emergency Stop active.'
          : `${computerCaps.browserRuntimeDetail}; sandbox files ${computerCaps.sandboxRoot} ready; native OS desktop GUI unavailable in headless container.`,
      },
      {
        id: 'education_market',
        name: 'Education Tutor & Market Simulator',
        status: 'healthy',
        detail: `${state.topicMastery?.length ?? 0} mastery topic(s) and simulated paper portfolio (₹${state.paperPortfolio.cashBalanceInr.toLocaleString('en-IN')} cash) active.`,
      },
      {
        id: 'security_posture',
        name: 'Security, Audit & Rate Guard',
        status: 'healthy',
        detail: `${state.auditLogs.length} audit log(s), ${state.securityThreats?.length ?? 0} threat event(s), sliding-window limiter & Origin guard active.`,
      },
    ];

    const summary = {
      total: modules.length,
      healthy: modules.filter((m) => m.status === 'healthy').length,
      degraded: modules.filter((m) => m.status === 'degraded').length,
      unavailable: modules.filter((m) => m.status === 'unavailable').length,
      activeTasks: taskRegistry.listActive().length,
    };

    res.json({
      checkedAt: new Date().toISOString(),
      hasGeminiKey: geminiConfigured,
      summary,
      modules,
    });
  });

  // Primary Multi-Stage Chat Inference Endpoint (Unified Invisible Brain + Parallel Pre-Inference + Cancellation)
  app.post('/api/chat', async (req, res) => {
    const startTotal = Date.now();
    let registeredRequestId: string | null = null;
    try {
      const {
        sessionId,
        requestId,
        message,
        forceDeepResearch = false,
        attachments = [],
      } = req.body as {
        sessionId?: string;
        requestId?: string;
        message?: string;
        forceDeepResearch?: boolean;
        attachments?: AttachmentInput[];
      };

      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'Message text is required.' });
        return;
      }

      const trimmedQuery = message.trim();
      const state = omegaxStore.getState();

      if (attachments.length > 0 && !state.permissions.documentAnalysis) {
        omegaxStore.addAuditLog({
          action: 'chat_inference',
          actor: 'user',
          status: 'blocked',
          detail: 'Document/image analysis blocked by active security permission settings.',
        });
        res.status(403).json({
          error: 'Document & image analysis is disabled in Security & Permissions.',
        });
        return;
      }

      let session = state.sessions.find((s) => s.id === sessionId);
      if (!session) {
        const now = new Date().toISOString();
        session = {
          id: `session-${Date.now()}`,
          title: trimmedQuery.slice(0, 48),
          createdAt: now,
          updatedAt: now,
          messages: [],
        };
        state.sessions = [session, ...state.sessions];
      } else if (session.messages.length === 0 && session.title === 'New Intelligence Session') {
        session.title = trimmedQuery.slice(0, 48);
      }

      const registration = taskRegistry.register(session.id, requestId);
      if (!registration.allowed || !registration.record) {
        res.status(429).json({ error: registration.reason || 'Request limit active.' });
        return;
      }
      registeredRequestId = registration.record.requestId;
      const abortSignal = registration.record.controller.signal;

      res.on('close', () => {
        if (!res.writableEnded && registeredRequestId) {
          taskRegistry.cancelByRequestId(registeredRequestId);
        }
      });

      const stages: ReasoningStage[] = [];

      // Stage 1: Language Detection + Unified Capability Plan
      const t1 = Date.now();
      const language = detectLanguage(trimmedQuery);
      const orchestrationPlan = planUnifiedOrchestration({
        query: trimmedQuery,
        attachments,
        hasStoredDocuments: (state.documents?.length ?? 0) > 0,
        forceDeepResearch,
      });
      stages.push({
        stage: 'Language & Context Analysis',
        status: 'completed',
        durationMs: Math.max(1, Date.now() - t1),
        summary: `Detected ${language.language} (${Math.round(language.confidence * 100)}% confidence); capabilities: ${orchestrationPlan.capabilities.join(', ')}.`,
      });

      // Stage 2: Intelligent Task Router
      const t2 = Date.now();
      const routing = routeTask({
        query: trimmedQuery,
        hasAttachments: attachments.length > 0,
        attachmentMimeTypes: attachments.map((a) => a.mimeType),
        hasHistory: session.messages.length > 0,
        forceDeepResearch: forceDeepResearch || orchestrationPlan.needsLiveResearch,
        routerConfig: state.routerConfig,
        permissions: state.permissions,
        feedback: state.feedback,
      });
      stages.push({
        stage: 'Intelligent Task Routing',
        status: routing.ambiguity?.isAmbiguous ? 'warning' : 'completed',
        durationMs: Math.max(1, Date.now() - t2),
        summary: routing.rationale,
      });

      // Stage 3: Parallel Pre-Inference (Attachments + Document RAG + Memory Retrieval + Environment Check)
      const t3 = Date.now();
      const contextWindow = buildConversationContext(
        session.messages.map((m) => ({ role: m.role, content: m.content })),
        session.rollingSummary ?? '',
        6
      );
      if (contextWindow.rollingSummary) {
        session.rollingSummary = redactSecretsFromText(contextWindow.rollingSummary);
        session.summarizedUpToCount = contextWindow.summarizedCount;
      }
      const refResolution = resolveConversationalReferences(trimmedQuery, contextWindow.recentMessages);
      const nonSensitiveMemories = state.memories.filter((m) => !m.encrypted && !m.sensitive);
      const embeddingGate = shouldSkipEmbeddingLookup({
        memoryEnabled: state.permissions.memoryEnabled,
        offlineMode: state.routerConfig.offlineMode,
        memories: nonSensitiveMemories,
        query: refResolution.resolvedQuery,
        requiredTools: routing.requiredTools,
      });

      const parsedDocumentsText: string[] = [];
      const geminiAttachments: AttachmentInput[] = [];

      const temporalIntent = classifyTemporalIntent(trimmedQuery);
      const shouldFetchWebContext =
        state.permissions.webSearchGrounding &&
        (routing.useSearchGrounding ||
          orchestrationPlan.needsLiveResearch ||
          temporalIntent === 'current_news' ||
          temporalIntent === 'historical' ||
          temporalIntent === 'future_outlook');

      const [memorySettled, attachmentsSettled, computerCapsSettled, liveWebSettled] = await Promise.allSettled([
        (async () => {
          const queryEmbedding = embeddingGate.skip
            ? undefined
            : await generateTextEmbedding(refResolution.resolvedQuery);
          return state.permissions.memoryEnabled
            ? retrieveRelevantMemories(refResolution.resolvedQuery, nonSensitiveMemories, {
                queryEmbedding,
                limit: 5,
              })
            : [];
        })(),
        (async () => {
          for (const att of attachments.slice(0, 3)) {
            if (abortSignal.aborted) break;
            const mime = (att.mimeType || '').toLowerCase();
            if (mime.startsWith('image/')) {
              geminiAttachments.push(att);
              continue;
            }
            if (!att.base64Data || typeof att.base64Data !== 'string') {
              throw new Error(`Attachment ${att.name || 'file'} is missing base64Data.`);
            }
            const cleanB64 = att.base64Data.includes(',') ? att.base64Data.split(',')[1] : att.base64Data;
            const buf = Buffer.from(cleanB64, 'base64');
            const validation = validateDocumentUpload({ name: att.name, sizeBytes: buf.length });
            if (!validation.valid) {
              throw new Error(validation.error || `Rejected attachment ${att.name}`);
            }
            const parsed = await parseUploadedDocumentBuffer({
              name: att.name,
              mimeType: att.mimeType,
              buffer: buf,
            });
            const textToUse =
              parsed.extractedText?.trim() ||
              parsed.summary?.trim() ||
              `Uploaded ${att.name} (${validation.category})`;
            parsedDocumentsText.push(`--- Attachment: ${att.name} ---\n${textToUse.slice(0, 6000)}`);

            // Persist valid uploaded document into internal Document Hub state if not already indexed
            const contentHash = computeSimpleContentHash(textToUse);
            if (!state.documents.some((d) => d.contentHash === contentHash)) {
              const chunks = chunkDocumentText(textToUse, 700);
              const newDoc: DocumentRecord = {
                id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                name: att.name,
                mimeType: att.mimeType,
                sizeBytes: buf.length,
                category: validation.category,
                pageCount: Math.max(1, chunks.reduce((mx, c) => Math.max(mx, c.page), 1)),
                extractedText: textToUse,
                chunks,
                tables: parsed.tables,
                summary: parsed.summary || textToUse.slice(0, 200),
                contentHash,
                parserUsed: parsed.parserUsed,
                embeddedAssetsNote: parsed.embeddedAssetsNote,
                spreadsheet: parsed.spreadsheet,
                createdAt: new Date().toISOString(),
              };
              state.documents = [newDoc, ...(state.documents ?? [])].slice(0, 60);
            }

            // Allow inline PDF bytes ONLY when Gemini PDF OCR/vision is needed and file <= 8MB
            if (validation.ext === 'pdf' && parsed.needsVisionOrPdfOcr && buf.length <= 8 * 1024 * 1024) {
              geminiAttachments.push(att);
            }
          }
        })(),
        orchestrationPlan.wantsComputerInspection
          ? diagnosticComputerManager.getCapabilities()
          : Promise.resolve(null),
        shouldFetchWebContext
          ? gatherPreInferenceWebContext({ query: refResolution.resolvedQuery, language })
          : Promise.resolve(null),
      ]);

      if (attachmentsSettled.status === 'rejected') {
        const msg =
          attachmentsSettled.reason instanceof Error
            ? attachmentsSettled.reason.message
            : 'Attachment processing failed.';
        res.status(400).json({ error: msg });
        return;
      }

      if (abortSignal.aborted) {
        res.status(499).json({ cancelled: true, error: 'Request cancelled.' });
        return;
      }

      const recalled = memorySettled.status === 'fulfilled' ? memorySettled.value : [];
      const retrievedDocChunks =
        orchestrationPlan.needsDocumentRag && state.documents.length > 0
          ? retrieveDocumentChunks(refResolution.resolvedQuery, state.documents, 5)
          : [];

      const computerCaps = computerCapsSettled.status === 'fulfilled' ? computerCapsSettled.value : null;
      const sandboxPreviewNote =
        computerCaps && orchestrationPlan.wantsComputerInspection
          ? `Browser automation ready: ${computerCaps.browserRuntimeDetail}. Workspace root: ${computerCaps.sandboxRoot}.`
          : undefined;

      const liveWebContext = liveWebSettled.status === 'fulfilled' ? liveWebSettled.value : null;

      const baseUnifiedContext = buildPreInferenceContextBlock({
        query: trimmedQuery,
        plan: orchestrationPlan,
        parsedDocumentsText,
        retrievedDocChunks,
        recalledMemories: recalled.map((r) => r.item),
        topicMastery: state.topicMastery,
        marketWatchlist: state.paperPortfolio?.watchlist,
        marketCashInr: state.paperPortfolio?.cashBalanceInr,
        sandboxPreviewNote,
      });

      const unifiedContext = [baseUnifiedContext, liveWebContext?.contextText ?? '']
        .filter(Boolean)
        .join('\n\n');

      stages.push({
        stage: 'Parallel Context & Memory Retrieval',
        status: state.permissions.memoryEnabled ? 'completed' : 'skipped',
        durationMs: Math.max(1, Date.now() - t3),
        summary: `Prepared ${recalled.length} memory record(s), ${parsedDocumentsText.length} attachment(s), ${retrievedDocChunks.length} document chunk(s)${liveWebContext?.sources.length ? `, ${liveWebContext.sources.length} live web reference(s)` : ''}.`,
      });

      // Stage 4: Multi-Model Execution with Resilience, Provider Fallback & Cancellation
      const t4 = Date.now();
      const memoryDigest = recalled.map((r) => `${r.item.id}:${r.item.updatedAt}`).join('|') || 'none';

      let lastProviderError = '';
      const execution = await executeWithResilience({
        routing,
        routerConfig: state.routerConfig,
        query: trimmedQuery,
        memoryDigest,
        cache: responseCache,
        healthMap: state.providerHealth,
        externalSignal: abortSignal,
        invoker: async (model: ModelId, modelSignal: AbortSignal) => {
          if (model === 'local-deterministic') {
            const readableReason = lastProviderError
              ? formatReadableGeminiError(lastProviderError)
              : undefined;
            if (
              state.permissions.webSearchGrounding &&
              (shouldFetchWebContext ||
                orchestrationPlan.needsLiveResearch ||
                temporalIntent !== 'general' ||
                trimmedQuery.split(/\s+/).length >= 3)
            ) {
              const liveFallback = await runLiveWebResearchFallback({
                query: refResolution.resolvedQuery,
                language,
                cloudError: readableReason,
              });
              if (liveFallback.sources && liveFallback.sources.length > 0) {
                return liveFallback;
              }
            }
            return buildUnifiedLocalFallbackResponse({
              query: trimmedQuery,
              language,
              memories: state.memories,
              plan: orchestrationPlan,
              parsedDocumentsText,
              retrievedDocChunks,
              reasonForFallback: readableReason,
            });
          }
          try {
            return await invokeGeminiChat({
              model,
              query: refResolution.resolvedQuery,
              history: contextWindow.recentMessages,
              conversationSummary: session.rollingSummary ?? contextWindow.rollingSummary,
              language,
              routing,
              recalledMemories: recalled.map((r) => r.item),
              attachments: geminiAttachments,
              unifiedContext,
              abortSignal: modelSignal,
            });
          } catch (err) {
            lastProviderError = formatReadableGeminiError(err);
            throw err;
          }
        },
      });

      if (abortSignal.aborted) {
        res.status(499).json({ cancelled: true, error: 'Request cancelled.' });
        return;
      }

      stages.push({
        stage: 'Multi-Model Reasoning Execution',
        status: execution.fallbackUsed ? 'warning' : 'completed',
        durationMs: Math.max(1, Date.now() - t4),
        summary: execution.cached
          ? `Served verified response from cache (${execution.modelUsed}).`
          : execution.fallbackUsed
            ? `Primary provider failed; executed fallback on ${execution.modelUsed}.`
            : `Executed on ${execution.modelUsed} (${routing.thinkingDepth}).`,
      });

      // Stage 5: Self-Check Verification Engine
      const t5 = Date.now();
      const selfCheck = runSelfCheck({
        query: trimmedQuery,
        responseText: execution.output.text,
        memories: state.memories,
        sources: execution.output.sources,
        usedSearchGrounding: routing.useSearchGrounding,
        isOfflineFallback: execution.modelUsed === 'local-deterministic',
      });
      stages.push({
        stage: 'Self-Check & Truth Audit',
        status: selfCheck.overallStatus === 'verified' ? 'completed' : 'warning',
        durationMs: Math.max(1, Date.now() - t5),
        summary: `Verification status: ${selfCheck.overallStatus} (${Math.round(selfCheck.confidenceScore * 100)}% calibrated confidence).`,
      });

      // Stage 6: Consent-First Memory Candidate Suggestion (never auto-saves)
      let memorySuggestion = undefined;
      if (
        state.permissions.memoryEnabled &&
        state.permissions.memoryAutoSuggest &&
        !detectSensitiveContent(trimmedQuery).sensitive
      ) {
        const heuristicCandidate = detectMemorySaveCandidate(trimmedQuery, execution.output.text);
        if (heuristicCandidate) {
          const readableMemories = state.memories.map(presentMemoryForClient);
          const dupCheck = findDuplicateOrConflict(
            {
              title: heuristicCandidate.title,
              content: heuristicCandidate.content,
              category: heuristicCandidate.category,
            },
            readableMemories
          );
          if (!dupCheck.duplicateOf) {
            if (hasGeminiKey() && !state.routerConfig.offlineMode && !abortSignal.aborted) {
              const refined = await summarizeMemoryCandidate(trimmedQuery, execution.output.text);
              if (refined?.shouldSuggest && refined.title && refined.content) {
                const allowedCats: MemoryCategory[] = [
                  'preference',
                  'project',
                  'instruction',
                  'decision',
                  'knowledge',
                  'ongoing_task',
                  'summary',
                  'correction',
                ];
                const refinedCat = allowedCats.includes(refined.category as MemoryCategory)
                  ? (refined.category as MemoryCategory)
                  : heuristicCandidate.category;
                memorySuggestion = {
                  category: refinedCat,
                  title: refined.title.slice(0, 80),
                  content: redactSecretsFromText(refined.content).slice(0, 320),
                  reasons: heuristicCandidate.reasons,
                };
              }
            } else {
              memorySuggestion = heuristicCandidate;
            }
          }
        }
      }

      if (abortSignal.aborted) {
        res.status(499).json({ cancelled: true, error: 'Request cancelled.' });
        return;
      }

      const tokenNotes: string[] = [];
      if (contextWindow.tokenSavedEstimate > 0) {
        tokenNotes.push(
          `Context compressed (${contextWindow.summarizedCount} older turns summarized, ~${contextWindow.tokenSavedEstimate} tokens saved)`
        );
      }
      if (embeddingGate.skip) {
        tokenNotes.push(embeddingGate.reason);
      }

      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        content: trimmedQuery,
        createdAt: new Date().toISOString(),
        language,
        attachments: attachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          sizeBytes: a.sizeBytes,
        })),
      };

      const totalTokens = execution.output.inputTokens + execution.output.outputTokens;
      const reasoningSummary = [
        `Decomposed into ${routing.decomposedSteps.length} step(s): ${routing.decomposedSteps.join(' -> ')}`,
        routing.adaptiveAdjustment ? routing.adaptiveAdjustment : null,
        execution.fallbackUsed ? `Fallback triggered: ${lastProviderError}` : null,
      ]
        .filter(Boolean)
        .join(' | ');

      const mergedSourcesMap = new Map<string, { title: string; url: string }>();
      for (const s of [...(execution.output.sources ?? []), ...(liveWebContext?.sources ?? [])]) {
        if (s.url && !mergedSourcesMap.has(s.url)) {
          mergedSourcesMap.set(s.url, s);
        }
      }
      const mergedSources = Array.from(mergedSourcesMap.values()).slice(0, 12);

      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now() + 1}`,
        role: 'assistant',
        content: execution.output.text,
        createdAt: new Date().toISOString(),
        language,
        routing,
        reasoningStages: stages,
        reasoningSummary,
        selfCheck,
        sources: mergedSources.length > 0 ? mergedSources : undefined,
        recalledMemories: recalled.map((r) => ({
          id: r.item.id,
          title: r.item.title,
          category: r.item.category,
          score: r.score,
        })),
        modelUsed: execution.modelUsed,
        latencyMs: Date.now() - startTotal,
        tokensUsed: totalTokens,
        cached: execution.cached,
        fallbackUsed: execution.fallbackUsed,
        memorySuggestion,
        tokenOptimizationNote: tokenNotes.length > 0 ? tokenNotes.join(' · ') : undefined,
        androidActionPlan: routing.androidCapability?.detected ? routing.androidCapability : undefined,
      };

      session.messages.push(userMsg, assistantMsg);
      session.updatedAt = new Date().toISOString();

      omegaxStore.addAuditLog({
        action: execution.fallbackUsed ? 'provider_fallback' : 'chat_inference',
        actor: 'system_router',
        status: execution.fallbackUsed ? 'fallback' : 'allowed',
        detail: `${routing.category} via ${execution.modelUsed}${execution.cached ? ' (cached)' : ''}`,
        modelUsed: execution.modelUsed,
        latencyMs: assistantMsg.latencyMs,
        tokensUsed: totalTokens,
      });

      omegaxStore.save();
      taskRegistry.complete(registeredRequestId);

      res.json({
        requestId: registeredRequestId,
        session,
        userMessage: userMsg,
        assistantMessage: assistantMsg,
        providerHealth: state.providerHealth,
      });
    } catch (err) {
      if (registeredRequestId) {
        taskRegistry.fail(registeredRequestId);
      }
      const msg = err instanceof Error ? err.message : 'Unexpected server error';
      if (msg.toLowerCase().includes('cancelled')) {
        if (!res.headersSent) {
          res.status(499).json({ cancelled: true, error: 'Request cancelled.' });
        }
        return;
      }
      omegaxStore.addAuditLog({
        action: 'chat_inference',
        actor: 'system_router',
        status: 'error',
        detail: msg,
      });
      if (!res.headersSent) {
        res.status(500).json({ error: msg });
      }
    } finally {
      if (registeredRequestId) {
        taskRegistry.complete(registeredRequestId);
      }
    }
  });

  // Deep Research endpoint
  app.post('/api/research', async (req, res) => {
    try {
      const { query } = req.body as { query?: string };
      if (!query || !query.trim()) {
        res.status(400).json({ error: 'Research query is required.' });
        return;
      }
      const state = omegaxStore.getState();
      if (!state.permissions.webSearchGrounding) {
        omegaxStore.addAuditLog({
          action: 'deep_research',
          actor: 'user',
          status: 'blocked',
          detail: 'Web Search Grounding permission is disabled.',
        });
        res.status(403).json({
          error: 'Web Search Grounding is disabled in Security & Permissions.',
        });
        return;
      }

      const start = Date.now();
      const language = detectLanguage(query);
      let output;
      let modelUsed: ModelId = 'gemini-4-hydrogen';
      try {
        output = await runDeepResearchQuery({
          query: query.trim(),
          language,
          useSearchGrounding: true,
        });
      } catch (cloudErr) {
        output = await runLiveWebResearchFallback({
          query: query.trim(),
          language,
          cloudError: formatReadableGeminiError(cloudErr),
        });
        modelUsed = 'local-deterministic';
      }

      const selfCheck = runSelfCheck({
        query: query.trim(),
        responseText: output.text,
        memories: state.memories,
        sources: output.sources,
        usedSearchGrounding: true,
      });

      const latencyMs = Date.now() - start;
      const tokensUsed = output.inputTokens + output.outputTokens;

      omegaxStore.addAuditLog({
        action: 'deep_research',
        actor: 'user',
        status: modelUsed === 'local-deterministic' ? 'fallback' : 'allowed',
        detail: `Deep research: "${query.trim().slice(0, 60)}" (${output.sources?.length ?? 0} citations)`,
        modelUsed,
        latencyMs,
        tokensUsed,
      });

      res.json({
        query: query.trim(),
        language,
        report: output.text,
        sources: output.sources ?? [],
        selfCheck,
        latencyMs,
        tokensUsed,
      });
    } catch (err) {
      const msg = formatReadableGeminiError(err, 'Deep research failed.');
      omegaxStore.addAuditLog({
        action: 'deep_research',
        actor: 'system_router',
        status: 'error',
        detail: msg,
      });
      res.status(500).json({ error: msg });
    }
  });

  // Memory CRUD + Semantic Search + Export
  app.get('/api/memories', (req, res) => {
    const state = omegaxStore.getState();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const layer = typeof req.query.layer === 'string' ? req.query.layer : 'all';
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : 'all';

    let items = state.memories.map(presentMemoryForClient);
    if (category !== 'all') {
      items = items.filter((m) => m.category === category);
    }
    if (layer !== 'all') {
      items = items.filter((m) => mapCategoryToLayer(m.category, m.layer) === layer);
    }
    if (projectId !== 'all') {
      items = items.filter((m) => m.projectId === projectId);
    }
    if (q) {
      const retrieved = retrieveRelevantMemories(q, items, {
        limit: 50,
        approvedOnly: false,
      });
      res.json({ memories: retrieved.map((r) => r.item) });
      return;
    }
    res.json({ memories: items });
  });

  app.post('/api/memories', async (req, res) => {
    try {
      const {
        category,
        layer,
        projectId,
        title,
        content,
        tags = [],
        importance = 4,
        encrypt = false,
        confirmSensitive = false,
        resolution = 'create',
      } = req.body as {
        category?: MemoryCategory;
        layer?: MemoryLayer;
        projectId?: string;
        title?: string;
        content?: string;
        tags?: string[];
        importance?: 1 | 2 | 3 | 4 | 5;
        encrypt?: boolean;
        confirmSensitive?: boolean;
        resolution?: 'create' | 'merge' | 'force';
      };
      if (!title?.trim() || !content?.trim()) {
        res.status(400).json({ error: 'Memory title and content are required.' });
        return;
      }

      const resolvedCategory: MemoryCategory = category ?? 'knowledge';
      const resolvedLayer: MemoryLayer = mapCategoryToLayer(resolvedCategory, layer);
      const cleanTitle = title.trim();
      const cleanContent = content.trim();

      const sensitiveCheck = detectSensitiveContent(`${cleanTitle} ${cleanContent}`);
      const isHardCredential = sensitiveCheck.reasons.some(
        (r) => r.includes('API key') || r.includes('Password')
      );
      if (sensitiveCheck.sensitive && !encrypt && (!confirmSensitive || isHardCredential)) {
        res.status(409).json({
          requiresSensitiveConfirmation: true,
          requiresEncryptionOnly: isHardCredential,
          reasons: sensitiveCheck.reasons,
          message: isHardCredential
            ? `Raw secret/credential detected (${sensitiveCheck.reasons.join(', ')}). OMEGAX never stores passwords or API keys unencrypted — save with AES-256-GCM encryption.`
            : `Sensitive information detected (${sensitiveCheck.reasons.join(', ')}). Encrypt this record before saving?`,
        });
        return;
      }

      const state = omegaxStore.getState();
      const readableExisting = state.memories.map(presentMemoryForClient);
      const dupCheck = findDuplicateOrConflict(
        {
          title: cleanTitle,
          content: cleanContent,
          category: resolvedCategory,
          projectId: projectId || undefined,
        },
        readableExisting
      );

      const matchedExisting = dupCheck.conflictWith ?? dupCheck.duplicateOf;
      if (matchedExisting && resolution === 'create') {
        res.status(409).json({
          conflictDetected: Boolean(dupCheck.conflictWith),
          duplicateDetected: Boolean(dupCheck.duplicateOf),
          existingMemory: matchedExisting,
          message: dupCheck.conflictWith
            ? `A memory titled "${matchedExisting.title}" already exists with different content.`
            : `A matching memory ("${matchedExisting.title}") already exists.`,
        });
        return;
      }

      const shouldEncrypt = Boolean(encrypt || sensitiveCheck.sensitive);
      if (matchedExisting && resolution === 'merge') {
        const idx = state.memories.findIndex((m) => m.id === matchedExisting.id);
        if (idx !== -1) {
          const baseItem = presentMemoryForClient(state.memories[idx]);
          const merged = applyMemoryCorrection(
            baseItem,
            cleanContent,
            'Merged overlapping or updated memory record',
            cleanTitle
          );
          merged.layer = resolvedLayer;
          merged.projectId = projectId || baseItem.projectId;
          merged.encrypted = shouldEncrypt || baseItem.encrypted;
          merged.sensitive = Boolean(shouldEncrypt || baseItem.sensitive);
          if (!merged.encrypted) {
            merged.embedding = await generateTextEmbedding(`${merged.title} ${merged.content}`);
          } else {
            merged.content = encryptSensitiveText(merged.content);
            merged.embedding = undefined;
          }
          state.memories[idx] = merged;
          responseCache.clear();
          omegaxStore.addAuditLog({
            action: 'memory_update',
            actor: 'user',
            status: 'allowed',
            detail: `Merged memory update into "${merged.title}"`,
          });
          res.json(presentMemoryForClient(merged));
          return;
        }
      }

      const now = new Date().toISOString();
      const embedding = shouldEncrypt
        ? undefined
        : await generateTextEmbedding(`${cleanTitle} ${cleanContent}`);

      const item: MemoryItem = {
        id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        layer: resolvedLayer,
        projectId: projectId || undefined,
        category: resolvedCategory,
        title: cleanTitle,
        content: shouldEncrypt ? encryptSensitiveText(cleanContent) : cleanContent,
        tags: Array.isArray(tags) ? tags : [],
        importance,
        approved: true,
        sensitive: shouldEncrypt,
        encrypted: shouldEncrypt,
        embedding,
        revisions: [],
        createdAt: now,
        updatedAt: now,
      };

      const retained = enforceMemoryRetentionPolicy([item, ...state.memories], 250);
      state.memories = retained.kept;
      responseCache.clear();
      omegaxStore.addAuditLog({
        action: 'memory_create',
        actor: 'user',
        status: 'allowed',
        detail: `Stored ${resolvedLayer} (${item.category}) memory: "${item.title}"${shouldEncrypt ? ' [AES-256-GCM]' : ''}${retained.prunedCount > 0 ? ` (pruned ${retained.prunedCount} low-priority record(s))` : ''}`,
      });

      res.json(presentMemoryForClient(item));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to store memory.' });
    }
  });

  app.patch('/api/memories/:id', async (req, res) => {
    const state = omegaxStore.getState();
    const idx = state.memories.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }

    const { title, content, reason, approved, layer, projectId } = req.body as {
      title?: string;
      content?: string;
      reason?: string;
      approved?: boolean;
      layer?: MemoryLayer;
      projectId?: string;
    };

    const rawExisting = state.memories[idx];
    let updated = presentMemoryForClient(rawExisting);
    if (typeof content === 'string' && content.trim()) {
      updated = applyMemoryCorrection(updated, content, reason ?? 'User memory correction', title);
      if (!updated.encrypted) {
        updated.embedding = await generateTextEmbedding(`${updated.title} ${updated.content}`);
      }
    } else if (typeof title === 'string' && title.trim()) {
      updated = { ...updated, title: title.trim(), updatedAt: new Date().toISOString() };
    }
    if (typeof approved === 'boolean') {
      updated = { ...updated, approved, updatedAt: new Date().toISOString() };
    }
    if (layer) {
      updated = { ...updated, layer, updatedAt: new Date().toISOString() };
    }
    if (typeof projectId === 'string') {
      updated = { ...updated, projectId: projectId || undefined, updatedAt: new Date().toISOString() };
    }

    const persisted = updated.encrypted
      ? { ...updated, content: encryptSensitiveText(updated.content) }
      : updated;

    state.memories[idx] = persisted;
    responseCache.clear();
    omegaxStore.addAuditLog({
      action: 'memory_update',
      actor: 'user',
      status: 'allowed',
      detail: `Updated memory "${updated.title}" (${reason || 'edited'})`,
    });

    res.json(presentMemoryForClient(persisted));
  });

  app.delete('/api/memories/:id', (req, res) => {
    const state = omegaxStore.getState();
    const existing = state.memories.find((m) => m.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    state.memories = state.memories.filter((m) => m.id !== req.params.id);
    responseCache.clear();
    omegaxStore.addAuditLog({
      action: 'memory_delete',
      actor: 'user',
      status: 'allowed',
      detail: `Deleted memory "${existing.title}" (${existing.category}) & invalidated response cache`,
    });
    res.json({ deletedId: req.params.id });
  });

  app.get('/api/memories/export', (_req, res) => {
    const state = omegaxStore.getState();
    const bundle = exportMemoriesBundle(state.memories.map(presentMemoryForClient));
    omegaxStore.addAuditLog({
      action: 'memory_export',
      actor: 'user',
      status: 'allowed',
      detail: `Exported ${state.memories.length} memory record(s) as JSON.`,
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="omegax-memory-export.json"');
    res.send(bundle);
  });

  // Feedback & Adaptive Learning
  app.post('/api/feedback', (req, res) => {
    const { messageId, sessionId, category, modelUsed, rating, correctionNote } = req.body as Partial<FeedbackEntry>;
    if (!messageId || !sessionId || !category || !modelUsed || !rating) {
      res.status(400).json({ error: 'Incomplete feedback payload.' });
      return;
    }
    const entry: FeedbackEntry = {
      id: `fb-${Date.now()}`,
      messageId,
      sessionId,
      category,
      modelUsed,
      rating,
      correctionNote: correctionNote?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    omegaxStore.addFeedback(entry);
    omegaxStore.addAuditLog({
      action: 'feedback_recorded',
      actor: 'user',
      status: 'allowed',
      detail: `Recorded "${rating}" feedback for ${category} on ${modelUsed}.`,
    });
    res.json(entry);
  });

  // Router Config & Provider Health Reset
  app.patch('/api/router-config', (req, res) => {
    const state = omegaxStore.getState();
    const patch = req.body as Partial<RouterConfig>;
    state.routerConfig = {
      ...state.routerConfig,
      ...patch,
    };
    if (patch.enableCache === false) {
      responseCache.clear();
    }
    omegaxStore.addAuditLog({
      action: 'router_config_change',
      actor: 'user',
      status: 'allowed',
      detail: `Updated router config (Primary: ${state.routerConfig.primaryModel}, Auto-route: ${state.routerConfig.autoRoute}, Offline: ${state.routerConfig.offlineMode}).`,
    });
    res.json(state.routerConfig);
  });

  app.post('/api/router-health/reset', (_req, res) => {
    const state = omegaxStore.getState();
    state.providerHealth = createInitialProviderHealth();
    responseCache.clear();
    omegaxStore.save();
    res.json(state.providerHealth);
  });

  // Security & Permissions
  app.patch('/api/permissions', (req, res) => {
    const state = omegaxStore.getState();
    const patch = req.body as Partial<PermissionSettings>;
    state.permissions = {
      ...state.permissions,
      ...patch,
    };
    omegaxStore.addAuditLog({
      action: 'permission_change',
      actor: 'user',
      status: 'allowed',
      detail: `Updated permissions: ${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    });
    res.json(state.permissions);
  });

  // Audio Transcription (gemini-3.5-transcribe)
  app.post('/api/audio/transcribe', async (req, res) => {
    const state = omegaxStore.getState();
    if (!state.permissions.voiceTranscription) {
      res.status(403).json({ error: 'Voice transcription is disabled in Security & Permissions.' });
      return;
    }
    try {
      const { base64Data, mimeType } = req.body as { base64Data?: string; mimeType?: string };
      if (!base64Data) {
        res.status(400).json({ error: 'Audio data is required.' });
        return;
      }
      const start = Date.now();
      const transcript = await transcribeAudioBase64(base64Data, mimeType ?? 'audio/webm');
      omegaxStore.addAuditLog({
        action: 'audio_transcribe',
        actor: 'user',
        status: 'allowed',
        detail: `Transcribed voice input (${transcript.length} chars).`,
        latencyMs: Date.now() - start,
      });
      res.json({ transcript });
    } catch (err) {
      res.status(500).json({ error: formatReadableGeminiError(err, 'Transcription failed.') });
    }
  });

  // Text-to-Speech (gemini-3.8-flash-lite-tts)
  app.post('/api/audio/tts', async (req, res) => {
    const state = omegaxStore.getState();
    if (!state.permissions.textToSpeech) {
      res.status(403).json({ error: 'Text-to-speech is disabled in Security & Permissions.' });
      return;
    }
    try {
      const { text, voice = 'Kore', style } = req.body as {
        text?: string;
        voice?: VoicePreset;
        style?: string;
      };
      if (!text?.trim()) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }
      const start = Date.now();
      const base64Audio = await synthesizeSpeechBase64(text, voice, style);
      omegaxStore.addAuditLog({
        action: 'audio_tts',
        actor: 'user',
        status: 'allowed',
        detail: `Synthesized voice playback (${voice}) via gemini-3.8-flash-lite-tts.`,
        latencyMs: Date.now() - start,
      });
      res.json({ base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      res.status(500).json({ error: formatReadableGeminiError(err, 'Speech synthesis failed.') });
    }
  });

  // Mount Phase 3–11 + V2–V6 API Routes
  registerPhaseRoutes(app, responseCache);

  // Vite dev middleware or static dist
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OMEGAX AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start OMEGAX AI server:', err);
  process.exit(1);
});

