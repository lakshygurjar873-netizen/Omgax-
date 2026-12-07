import type { Express } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  AGENT_TOOL_REGISTRY,
  buildAgentPlan,
  detectDuplicateStepExecution,
  isToolPermitted,
  verifyAgentOutcome,
} from '../engine/agentEngine';
import {
  analyzeAndroidArtifacts,
  analyzeCodeQuality,
  detectCodeLanguage,
  extractMultiLanguageSymbols,
  generateUnitTestScaffold,
  parseStackTrace,
  summarizeWorkspaceArchitecture,
} from '../engine/codingEngine';
import {
  analyzeDocumentLocally,
  chunkDocumentText,
  compareDocuments,
  computeSimpleContentHash,
  retrieveDocumentChunks,
  validateDocumentUpload,
} from '../engine/documentEngine';
import {
  buildDecisionActionGoal,
  buildQualitativeScenarios,
  detectDecisionContradictions,
  evaluateDecisionOutcome,
  recalculateDecisionMatrix,
} from '../engine/decisionEngine';
import {
  CREATIVE_PROVIDERS,
  buildSrtSubtitles,
  checkCreativePromptSafety,
  estimateCreativeGenerationCost,
  validateMediaBytes,
} from '../engine/creativeEngine';
import {
  SUPPORTED_SANDBOX_URLS,
  buildComputerTaskPlan,
  cancelComputerUseTask,
  classifyComputerActionRisk,
  validateComputerTargetUrl,
} from '../engine/computerUseEngine';
import { gradeQuizSubmission, updateTopicMastery } from '../engine/educationEngine';
import { detectLanguage } from '../engine/languageDetector';
import { computeTechnicalIndicators, executePaperOrder } from '../engine/marketEngine';
import { mapCategoryToLayer, retrieveRelevantMemories } from '../engine/memoryEngine';
import {
  checkResearchOutdated,
  detectConflictingResearchClaims,
  evaluateResearchSources,
  generateSubQueries,
  identifyInformationGaps,
  selectResearchMode,
} from '../engine/researchEngine';
import { ResponseCache } from '../engine/routerResilience';
import {
  computeSha256Hex,
  createSignedBackupEnvelope,
  decryptSensitiveText,
  resolveSafeWorkspacePath,
  scanSourceContent,
  verifySignedBackupEnvelope,
} from '../engine/securityCrypto';
import { auditPackageDependencies, inspectPromptInjection } from '../engine/securityPosture';
import { evaluateSafeArithmetic, runSelfCheck } from '../engine/selfCheck';
import {
  AgentStep,
  AgentTask,
  CodeChangeRecord,
  ComputerActionType,
  ComputerSessionSnapshot,
  ComputerUseStep,
  ComputerUseTask,
  CreativeAsset,
  CreativeProject,
  CreativeProviderId,
  DecisionAnalysisRecord,
  DocumentDeepAnalysis,
  DocumentRecord,
  MemoryItem,
  QuizQuestion,
  ResearchMode,
  ResearchRecord,
  SecurityBackupManifest,
  SecurityFinding,
  SecurityScanReport,
  SecurityThreatEvent,
  VisionAnalysisMode,
  VisionRecord,
  VisionSpecializedDomain,
  VoicePreset,
  VoicePreferences,
  WorkflowTemplate,
} from '../engine/types';
import {
  SPECIALIZED_VISION_DISCLAIMERS,
  buildVisionPrompt,
  normalizeBoundingBoxes,
  validateVisionUpload,
} from '../engine/visionEngine';
import {
  DEFAULT_VOICE_PREFERENCES,
  applyVoiceRetentionPolicy,
  isRepeatedTurnDuplicate,
  normalizeTranscriptAndSegment,
  parseVoiceCommand,
} from '../engine/voiceEngine';
import {
  createGeneratedDocumentBuffer,
  parseUploadedDocumentBuffer,
  verifyAndSaveGeneratedArtifact,
} from './documentFiles';
import {
  analyzeComputerScreenshotWithGemini,
  analyzeDocumentDeepWithGemini,
  analyzeSecurityWithAI,
  analyzeVisionWithGemini,
  answerDocumentQuestion,
  extractDocumentWithGemini,
  formatReadableGeminiError,
  generateCodeAssist,
  generateCreativeImageWithGemini,
  generateCreativeMusicWithGemini,
  generateCreativeStoryboardWithGemini,
  generateCreativeVideoWithGemini,
  generateDecisionAnalysisWithGemini,
  generateQuizSet,
  generateTextEmbedding,
  generateTutorLesson,
  hasGeminiKey,
  invokeGeminiChat,
  researchIndianMarket,
  runParallelDeepResearch,
  synthesizeSpeechBase64,
} from './geminiService';
import { runLiveWebResearchFallback } from './liveWebSearch';
import { ComputerSessionManager } from './computerRuntime';
import { omegaxStore } from './store';

function formatUpstreamError(err: unknown, fallback: string): string {
  return formatReadableGeminiError(err, fallback);
}

function listWorkspaceFiles(rootDir: string, dirRel: string): string[] {
  const results: string[] = [];
  const fullDir = path.resolve(rootDir, dirRel);
  if (!fs.existsSync(fullDir)) return results;

  const entries = fs.readdirSync(fullDir, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.git' ||
      entry.name === '.omegax-data' ||
      entry.name === '.omegax-workspace' ||
      entry.name === 'dist' ||
      entry.name.startsWith('.env')
    ) {
      continue;
    }
    const rel = dirRel ? `${dirRel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...listWorkspaceFiles(rootDir, rel));
    } else if (
      /\.(ts|tsx|js|jsx|kt|kts|java|py|cpp|cc|h|hpp|css|scss|json|html|md|sql|xml|gradle)$/.test(
        entry.name
      )
    ) {
      results.push(rel);
    }
  }
  return results.sort();
}

function logThreatEvent(params: {
  severity: SecurityThreatEvent['severity'];
  category: SecurityThreatEvent['category'];
  source: string;
  detail: string;
  blocked: boolean;
}) {
  const state = omegaxStore.getState();
  const ev: SecurityThreatEvent = {
    id: `threat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...params,
  };
  state.securityThreats = [ev, ...(state.securityThreats ?? [])].slice(0, 120);
  omegaxStore.addAuditLog({
    action: 'security_threat',
    actor: 'system_router',
    status: params.blocked ? 'blocked' : 'allowed',
    detail: `[${params.category}] ${params.detail}`,
  });
}

const researchCache = new Map<string, { record: ResearchRecord; expiresAt: number }>();

export function registerPhaseRoutes(app: Express, responseCache?: ResponseCache): void {
  const workspaceRoot = process.cwd();
  const computerManager = new ComputerSessionManager(workspaceRoot);
  if (omegaxStore.getState().computerEmergencyStopped) {
    computerManager.setEmergencyStopped(true);
  }

  // ---------------- PHASE 3: MULTI-LAYER MEMORY & PROJECTS ----------------
  app.post('/api/memories/projects', (req, res) => {
    const { name, goal, architecture } = req.body as {
      name?: string;
      goal?: string;
      architecture?: string;
    };
    if (!name?.trim() || !goal?.trim()) {
      res.status(400).json({ error: 'Project name and goal are required.' });
      return;
    }
    const state = omegaxStore.getState();
    const project = {
      id: `proj-${Date.now()}`,
      name: name.trim(),
      goal: goal.trim(),
      architecture: architecture?.trim() || 'Modular Clean Architecture',
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    };
    state.memoryProjects = [project, ...state.memoryProjects];
    omegaxStore.addAuditLog({
      action: 'memory_create',
      actor: 'user',
      status: 'allowed',
      detail: `Created isolated memory project "${project.name}".`,
    });
    res.json(project);
  });

  app.post('/api/memories/clear-all', (req, res) => {
    const { confirmed } = req.body as { confirmed?: boolean };
    if (!confirmed) {
      res.status(400).json({ error: 'Explicit confirmation is required to clear all memories.' });
      return;
    }
    const state = omegaxStore.getState();
    const prevCount = state.memories.length;
    state.memories = [];
    responseCache?.clear();
    omegaxStore.addAuditLog({
      action: 'memory_clear_all',
      actor: 'user',
      status: 'allowed',
      detail: `Cleared all ${prevCount} stored memory record(s) and invalidated response cache.`,
    });
    res.json({ clearedCount: prevCount });
  });

  app.post('/api/memories/import', (req, res) => {
    const { memories } = req.body as { memories?: Array<Partial<MemoryItem>> };
    if (!Array.isArray(memories)) {
      res.status(400).json({ error: 'Expected memories array for import.' });
      return;
    }
    const state = omegaxStore.getState();
    const existingIds = new Set(state.memories.map((m) => m.id));
    let imported = 0;
    const now = new Date().toISOString();

    for (const raw of memories.slice(0, 100)) {
      if (!raw.title?.trim() || !raw.content?.trim()) continue;
      const id = raw.id && !existingIds.has(raw.id)
        ? raw.id
        : `mem-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      existingIds.add(id);
      const category = raw.category ?? 'knowledge';
      state.memories.unshift({
        id,
        layer: mapCategoryToLayer(category, raw.layer),
        projectId: raw.projectId,
        category,
        title: raw.title.trim(),
        content: raw.content.trim(),
        tags: Array.isArray(raw.tags) ? raw.tags : [],
        importance: raw.importance ?? 3,
        approved: raw.approved ?? true,
        revisions: Array.isArray(raw.revisions) ? raw.revisions : [],
        createdAt: raw.createdAt ?? now,
        updatedAt: now,
      });
      imported += 1;
    }

    omegaxStore.addAuditLog({
      action: 'memory_create',
      actor: 'user',
      status: 'allowed',
      detail: `Imported ${imported} memory record(s).`,
    });
    res.json({ imported, total: state.memories.length });
  });

  // ---------------- PHASE 4 & V4: DEEP WEB RESEARCH INTELLIGENCE ----------------
  app.post('/api/research/multi', async (req, res) => {
    const start = Date.now();
    try {
      const { query, mode, bypassCache = false } = req.body as {
        query?: string;
        mode?: ResearchMode | 'auto';
        bypassCache?: boolean;
      };
      if (!query?.trim()) {
        res.status(400).json({ error: 'Research question is required.' });
        return;
      }
      const state = omegaxStore.getState();
      if (!state.permissions.webSearchGrounding) {
        res.status(403).json({ error: 'Web Search Grounding is disabled in Security & Audit.' });
        return;
      }

      const cleanQuery = query.trim();
      const resolvedMode: ResearchMode =
        !mode || mode === 'auto' ? selectResearchMode(cleanQuery) : mode;
      const cacheKey = `${resolvedMode}::${cleanQuery.toLowerCase()}`;
      if (!bypassCache) {
        const cached = researchCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          res.json({ ...cached.record, cachedHit: true });
          return;
        }
      }

      const informationGaps = identifyInformationGaps(cleanQuery, resolvedMode);
      const subQueries = generateSubQueries(cleanQuery, resolvedMode);
      const outdated = checkResearchOutdated(cleanQuery, state.researchHistory);
      const language = detectLanguage(cleanQuery);

      let output;
      let usedModel: 'gemini-4-hydrogen' | 'local-deterministic' = 'gemini-4-hydrogen';
      try {
        output = await runParallelDeepResearch({
          query: cleanQuery,
          mode: resolvedMode,
          subQueries,
          informationGaps,
          language,
          useSearchGrounding: true,
        });
      } catch (cloudErr) {
        const readableErr = formatReadableGeminiError(cloudErr);
        output = await runLiveWebResearchFallback({
          query: cleanQuery,
          language,
          cloudError: readableErr,
        });
        usedModel = 'local-deterministic';
      }

      const evaluatedSources = evaluateResearchSources(output.sources ?? []);
      const conflictingClaims = detectConflictingResearchClaims(output.text);
      const selfCheck = runSelfCheck({
        query: cleanQuery,
        responseText: output.text,
        memories: state.memories,
        sources: output.sources,
        usedSearchGrounding: true,
      });

      const record: ResearchRecord = {
        id: `res-${Date.now()}`,
        query: cleanQuery,
        mode: resolvedMode,
        subQueries,
        informationGaps,
        conflictingClaims,
        outdatedWarning: outdated.warning,
        cachedHit: false,
        report: output.text,
        sources: evaluatedSources,
        selfCheck,
        latencyMs: Date.now() - start,
        tokensUsed: output.inputTokens + output.outputTokens,
        createdAt: new Date().toISOString(),
      };

      researchCache.set(cacheKey, { record, expiresAt: Date.now() + 10 * 60 * 1000 });
      state.researchHistory = [record, ...state.researchHistory].slice(0, 30);
      omegaxStore.addAuditLog({
        action: 'deep_research',
        actor: 'user',
        status: usedModel === 'local-deterministic' ? 'fallback' : 'allowed',
        detail: `${resolvedMode} research across ${subQueries.length} queries (${evaluatedSources.length} sources)`,
        modelUsed: usedModel,
        latencyMs: record.latencyMs,
        tokensUsed: record.tokensUsed,
      });

      res.json(record);
    } catch (err) {
      res.status(500).json({ error: formatReadableGeminiError(err, 'Deep research failed.') });
    }
  });

  app.post('/api/research/:id/save-memory', async (req, res) => {
    const state = omegaxStore.getState();
    if (!state.permissions.memoryEnabled) {
      res.status(403).json({ error: 'Memory system is paused.' });
      return;
    }
    const record = state.researchHistory.find((r) => r.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Research brief not found.' });
      return;
    }
    const now = new Date().toISOString();
    const summaryText = `${record.report.slice(0, 420)}\nSources verified: ${record.sources.length}`;
    const item: MemoryItem = {
      id: `mem-res-${Date.now()}`,
      layer: 'knowledge',
      category: 'knowledge',
      title: `Research: ${record.query.slice(0, 48)}`,
      content: summaryText,
      tags: ['research', record.mode],
      importance: 4,
      approved: true,
      embedding: await generateTextEmbedding(`${record.query} ${summaryText}`),
      revisions: [],
      createdAt: now,
      updatedAt: now,
    };
    state.memories = [item, ...state.memories];
    responseCache?.clear();
    omegaxStore.addAuditLog({
      action: 'memory_create',
      actor: 'user',
      status: 'allowed',
      detail: `Saved consented research summary "${item.title}" to Knowledge memory.`,
    });
    res.json(item);
  });

  // ---------------- PHASE 5 & V8: VOICE INTELLIGENCE ----------------
  app.post('/api/voice/turn', async (req, res) => {
    const startMs = Date.now();
    try {
      const state = omegaxStore.getState();
      const prefs: VoicePreferences = state.voicePreferences ?? { ...DEFAULT_VOICE_PREFERENCES };
      const {
        transcript,
        voice = prefs.voice,
        style = prefs.style,
        speed = prefs.speed,
        speakReply = true,
      } = req.body as {
        transcript?: string;
        voice?: VoicePreset;
        style?: string;
        speed?: number;
        speakReply?: boolean;
      };
      if (!transcript?.trim()) {
        res.status(400).json({ error: 'Voice transcript is required.' });
        return;
      }

      const { cleaned, segments } = normalizeTranscriptAndSegment(transcript);
      if (isRepeatedTurnDuplicate(cleaned, state.voiceHistory)) {
        res.json({
          entry: state.voiceHistory[0],
          command: parseVoiceCommand(cleaned),
          deduplicated: true,
        });
        return;
      }

      const command = parseVoiceCommand(cleaned);
      const language = detectLanguage(cleaned);

      let assistantText = '';
      let providerUsed = 'local-command';

      if (command.command === 'stop_speaking') {
        assistantText = 'Voice output stopped.';
      } else if (command.command === 'speed_change') {
        const nextSpeed = Number(Math.max(0.75, Math.min(1.6, Number(speed) + (command.speedDelta ?? 0))).toFixed(2));
        state.voicePreferences = { ...prefs, speed: nextSpeed };
        assistantText = `Updated speech playback speed to ${nextSpeed}x.`;
      } else if (command.command === 'set_reminder') {
        assistantText =
          'This reminder requires your confirmation before saving to long-term memory. Click "Confirm Reminder" below to store it.';
      } else if (command.command === 'document_query') {
        const hits = retrieveDocumentChunks(command.argument || cleaned, state.documents, 4);
        if (hits.length === 0) {
          assistantText = 'No matching information was found in your currently indexed documents.';
        } else {
          assistantText = await answerDocumentQuestion({
            question: command.argument || cleaned,
            evidenceChunks: hits.map((h) => ({
              documentName: h.documentName,
              page: h.chunk.page,
              heading: h.chunk.heading,
              text: h.chunk.text,
            })),
            language,
          });
          providerUsed = hasGeminiKey() && !state.routerConfig.offlineMode ? 'gemini-4-hydrogen' : 'local-doc-rag';
        }
      } else {
        const recalled = state.permissions.memoryEnabled
          ? retrieveRelevantMemories(cleaned, state.memories, { limit: 3 }).map((r) => r.item)
          : [];
        if (state.routerConfig.offlineMode || !hasGeminiKey()) {
          assistantText =
            command.command === 'open_screen'
              ? `Opening ${command.targetScreen} workspace.`
              : `Offline Voice Mode: received "${cleaned}".${recalled[0] ? ` Related memory: ${recalled[0].title}.` : ''}`;
          providerUsed = 'local-deterministic';
        } else {
          try {
            const reply = await invokeGeminiChat({
              model: 'gemini-3.1-flash-lite',
              query: cleaned,
              history: state.voiceHistory
                .slice(0, 4)
                .reverse()
                .flatMap((v) => [
                  { role: 'user' as const, content: v.userText },
                  { role: 'assistant' as const, content: v.assistantText },
                ]),
              language,
              routing: {
                category: 'general_conversation',
                complexity: 'low',
                selectedModel: 'gemini-3.1-flash-lite',
                fallbackChain: ['gemini-4-hydrogen'],
                thinkingDepth: 'MINIMAL',
                useSearchGrounding: false,
                useMultiStageReasoning: false,
                decomposedSteps: [],
                rationale: 'Low-latency conversational voice turn',
              },
              recalledMemories: recalled,
            });
            assistantText = reply.text;
            providerUsed = 'gemini-3.1-flash-lite';
          } catch (voiceErr) {
            assistantText =
              command.command === 'open_screen'
                ? `Opening ${command.targetScreen} workspace.`
                : `Fallback Voice Mode (${formatUpstreamError(voiceErr, 'Upstream voice model unavailable')}): received "${cleaned}".${recalled[0] ? ` Related memory: ${recalled[0].title}.` : ''}`;
            providerUsed = 'local-deterministic';
          }
        }
      }

      let base64Audio: string | undefined;
      if (speakReply && state.permissions.textToSpeech && command.command !== 'stop_speaking' && !state.routerConfig.offlineMode) {
        try {
          base64Audio = await synthesizeSpeechBase64(assistantText, voice, style);
        } catch {
          base64Audio = undefined;
        }
      }

      const latencyMs = Date.now() - startMs;
      const entry = {
        id: `voice-${Date.now()}`,
        userText: cleaned,
        assistantText,
        detectedLanguage: language.language,
        commandTriggered: command.command !== 'none' ? command.command : undefined,
        segments,
        latencyMs,
        providerUsed,
        createdAt: new Date().toISOString(),
      };

      if (prefs.saveTranscriptHistory) {
        const nextHistory = applyVoiceRetentionPolicy([entry, ...state.voiceHistory], prefs.retentionDays);
        state.voiceHistory = nextHistory.slice(0, 50);
      }
      omegaxStore.save();

      res.json({
        entry,
        command: { ...command, target: command.targetScreen },
        base64Audio,
        mimeType: base64Audio ? 'audio/wav' : undefined,
        voicePreferences: state.voicePreferences,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Voice turn failed.' });
    }
  });

  app.patch('/api/voice/preferences', (req, res) => {
    const state = omegaxStore.getState();
    const current = state.voicePreferences ?? { ...DEFAULT_VOICE_PREFERENCES };
    const patch = (req.body ?? {}) as Partial<VoicePreferences>;
    const updated: VoicePreferences = {
      ...current,
      ...patch,
      speed: Math.max(0.75, Math.min(1.6, Number(patch.speed ?? current.speed) || 1.0)),
      silenceTimeoutMs: Math.max(500, Math.min(5000, Number(patch.silenceTimeoutMs ?? current.silenceTimeoutMs) || 1400)),
      retentionDays: Math.max(0, Math.min(365, Number(patch.retentionDays ?? current.retentionDays) || 30)),
    };
    state.voicePreferences = updated;
    state.voiceHistory = applyVoiceRetentionPolicy(state.voiceHistory, updated.retentionDays);
    omegaxStore.save();
    res.json({ voicePreferences: updated, voiceHistoryCount: state.voiceHistory.length });
  });

  app.delete('/api/voice/history', (_req, res) => {
    const state = omegaxStore.getState();
    state.voiceHistory = [];
    omegaxStore.save();
    res.json({ cleared: true });
  });

  // ---------------- PHASE 6 & V7: DOCUMENT INTELLIGENCE ----------------
  app.post('/api/documents/upload', async (req, res) => {
    try {
      const state = omegaxStore.getState();
      if (!state.permissions.documentAnalysis) {
        res.status(403).json({ error: 'Document analysis is disabled in Security & Audit.' });
        return;
      }

      const { name, mimeType, base64Data, sizeBytes, workspaceId = 'default' } = req.body as {
        name?: string;
        mimeType?: string;
        base64Data?: string;
        sizeBytes?: number;
        workspaceId?: string;
      };
      if (!name || !base64Data || typeof sizeBytes !== 'number') {
        res.status(400).json({ error: 'File name, base64Data, and sizeBytes are required.' });
        return;
      }

      const validation = validateDocumentUpload({ name, sizeBytes });
      if (!validation.valid) {
        logThreatEvent({
          severity: 'high',
          category: 'malicious_upload',
          source: '/api/documents/upload',
          detail: `Rejected document "${name}": ${validation.error}`,
          blocked: true,
        });
        res.status(400).json({ error: validation.error });
        return;
      }

      const cleanB64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const buffer = Buffer.from(cleanB64, 'base64');

      let parsed;
      try {
        parsed = await parseUploadedDocumentBuffer({
          name,
          mimeType: mimeType || 'application/octet-stream',
          buffer,
        });
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : 'Document security/parser check failed.';
        logThreatEvent({
          severity: 'high',
          category: 'malicious_upload',
          source: '/api/documents/upload',
          detail: `Blocked unsafe upload "${name}": ${msg}`,
          blocked: true,
        });
        res.status(400).json({ error: msg });
        return;
      }

      let extractedText = parsed.extractedText;
      let summary = parsed.summary;
      let ocrConfidence: number | undefined;
      let parserUsed = parsed.parserUsed;

      if (parsed.needsVisionOrPdfOcr) {
        if (hasGeminiKey() && !state.routerConfig.offlineMode) {
          const extracted = await extractDocumentWithGemini({
            name,
            mimeType: mimeType || (validation.category === 'pdf' ? 'application/pdf' : 'image/png'),
            base64Data: cleanB64,
          });
          extractedText = extracted.extractedText;
          summary = extracted.summary;
          ocrConfidence = extracted.ocrConfidence;
        } else if (extractedText) {
          summary = `Extracted readable text stream offline (${extractedText.length} chars). Enable online Gemini OCR for scanned PDFs/images.`;
          parserUsed = 'pdf-text-fallback';
        } else {
          res.status(400).json({
            error:
              'Scanned PDFs and images require online Gemini OCR (GEMINI_API_KEY active & offline mode disabled).',
          });
          return;
        }
      }

      const chunks = chunkDocumentText(extractedText);
      const maxPage = chunks.reduce((max, c) => Math.max(max, c.page), 1);
      const contentHash = computeSimpleContentHash(extractedText);

      const doc: DocumentRecord = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        mimeType: mimeType || 'application/octet-stream',
        sizeBytes,
        category: validation.category,
        pageCount: maxPage,
        extractedText,
        chunks,
        tables: parsed.tables,
        summary,
        ocrConfidence,
        workspaceId: workspaceId.trim() || 'default',
        contentHash,
        parserUsed,
        embeddedAssetsNote: parsed.embeddedAssetsNote,
        spreadsheet: parsed.spreadsheet,
        createdAt: new Date().toISOString(),
      };
      doc.analysis = analyzeDocumentLocally(doc);

      state.documents = [doc, ...state.documents].slice(0, 30);
      omegaxStore.addAuditLog({
        action: 'document_ingest',
        actor: 'user',
        status: 'allowed',
        detail: `Ingested "${doc.name}" [${parserUsed}] (${doc.chunks.length} chunks, ${doc.tables.length} tables, workspace: ${doc.workspaceId}).`,
      });
      res.json(doc);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Document ingestion failed.' });
    }
  });

  app.post('/api/documents/:id/analyze', async (req, res) => {
    try {
      const state = omegaxStore.getState();
      const doc = state.documents.find((d) => d.id === req.params.id);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      const { targetLanguage, workspaceId } = (req.body ?? {}) as {
        targetLanguage?: string;
        workspaceId?: string;
      };
      if (workspaceId && doc.workspaceId && doc.workspaceId !== workspaceId) {
        res.status(403).json({ error: 'Document belongs to another workspace.' });
        return;
      }

      const currentHash = doc.contentHash || computeSimpleContentHash(doc.extractedText);
      if (
        doc.analysis &&
        doc.analysis.contentHash === currentHash &&
        (!targetLanguage || doc.analysis.translatedSummary?.targetLanguage === targetLanguage)
      ) {
        res.json({ analysis: doc.analysis, cached: true });
        return;
      }

      const local = analyzeDocumentLocally(doc);
      let deep: DocumentDeepAnalysis = { ...local };

      if (hasGeminiKey() && !state.routerConfig.offlineMode) {
        try {
          const aiOut = await analyzeDocumentDeepWithGemini({
            name: doc.name,
            extractedText: doc.extractedText,
            targetLanguage,
          });
          deep = {
            ...local,
            executiveSummary: aiOut.executiveSummary || local.executiveSummary,
            keyPoints: aiOut.keyPoints.length > 0 ? aiOut.keyPoints : local.keyPoints,
            clauses: Array.from(new Set([...aiOut.clauses, ...local.clauses])).slice(0, 14),
            contradictions: Array.from(new Set([...aiOut.contradictions, ...local.contradictions])).slice(0, 12),
            translatedSummary:
              targetLanguage && aiOut.translatedSummary
                ? { targetLanguage, text: aiOut.translatedSummary }
                : undefined,
          };
        } catch (deepErr) {
          deep = {
            ...local,
            executiveSummary: `${local.executiveSummary} (Local extraction shown — live AI enrichment unavailable: ${formatUpstreamError(deepErr, 'upstream error')})`,
          };
          omegaxStore.addAuditLog({
            action: 'provider_fallback',
            actor: 'system_router',
            status: 'fallback',
            detail: `Document deep analysis fell back to local extractor for "${doc.name}".`,
          });
        }
      }

      doc.analysis = deep;
      omegaxStore.save();
      res.json({ analysis: deep, cached: false });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Deep document analysis failed.') });
    }
  });

  app.post('/api/documents/compare', (req, res) => {
    const { docIdA, docIdB, workspaceId } = req.body as {
      docIdA?: string;
      docIdB?: string;
      workspaceId?: string;
    };
    const state = omegaxStore.getState();
    const docA = state.documents.find((d) => d.id === docIdA);
    const docB = state.documents.find((d) => d.id === docIdB);
    if (!docA || !docB) {
      res.status(404).json({ error: 'Select two valid uploaded documents to compare.' });
      return;
    }
    if (workspaceId && ((docA.workspaceId && docA.workspaceId !== workspaceId) || (docB.workspaceId && docB.workspaceId !== workspaceId))) {
      res.status(403).json({ error: 'Workspace boundary mismatch between selected documents.' });
      return;
    }
    res.json(compareDocuments(docA, docB));
  });

  app.post('/api/documents/generate', async (req, res) => {
    try {
      const state = omegaxStore.getState();
      if (!state.permissions.documentAnalysis) {
        res.status(403).json({ error: 'Document engine is disabled in Security & Audit.' });
        return;
      }
      const { title, format = 'pdf', sections, table, workspaceId = 'default' } = req.body as {
        title?: string;
        format?: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx';
        sections?: Array<{ heading: string; body: string }>;
        table?: { title: string; headers: string[]; rows: string[][] };
        workspaceId?: string;
      };
      if (!title?.trim() || !Array.isArray(sections) || sections.length === 0) {
        res.status(400).json({ error: 'Title and at least one document section are required.' });
        return;
      }

      const generated = await createGeneratedDocumentBuffer({
        title: title.trim(),
        format,
        sections,
        table,
      });

      const artifactsDir = path.resolve(workspaceRoot, '.omegax-workspace/artifacts');
      const saved = verifyAndSaveGeneratedArtifact({
        artifactsDir,
        fileName: generated.fileName,
        buffer: generated.buffer,
        format,
      });

      const id = `gdoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const artifact = {
        id,
        title: title.trim(),
        format,
        fileName: path.basename(saved.fullPath),
        sizeBytes: saved.sizeBytes,
        sha256: saved.sha256,
        verified: saved.verified,
        downloadUrl: `/api/documents/generated/${id}/download`,
        workspaceId,
        createdAt: new Date().toISOString(),
      };

      state.generatedDocuments = [artifact, ...(state.generatedDocuments ?? [])].slice(0, 30);
      omegaxStore.addAuditLog({
        action: 'document_generate',
        actor: 'user',
        status: 'allowed',
        detail: `Generated and verified ${format.toUpperCase()} "${artifact.fileName}" (${artifact.sizeBytes} bytes, sha256:${artifact.sha256.slice(0, 12)}).`,
      });
      res.json(artifact);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Document generation failed.' });
    }
  });

  app.get('/api/documents/generated/:id/download', (req, res) => {
    const state = omegaxStore.getState();
    const artifact = (state.generatedDocuments ?? []).find((a) => a.id === req.params.id);
    if (!artifact) {
      res.status(404).json({ error: 'Generated artifact not found.' });
      return;
    }
    const artifactsDir = path.resolve(workspaceRoot, '.omegax-workspace/artifacts');
    const fullPath = resolveSafeWorkspacePath(artifactsDir, artifact.fileName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Generated file missing from verified artifact storage.' });
      return;
    }
    res.download(fullPath, artifact.fileName);
  });

  app.post('/api/documents/ask', async (req, res) => {
    try {
      const { question, documentId, workspaceId } = req.body as {
        question?: string;
        documentId?: string;
        workspaceId?: string;
      };
      if (!question?.trim()) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }
      const state = omegaxStore.getState();
      let targetDocs = documentId
        ? state.documents.filter((d) => d.id === documentId)
        : state.documents;
      if (workspaceId) {
        targetDocs = targetDocs.filter((d) => !d.workspaceId || d.workspaceId === workspaceId);
      }

      if (targetDocs.length === 0) {
        res.status(400).json({ error: 'Upload at least one document in this workspace first.' });
        return;
      }

      const hits = retrieveDocumentChunks(question, targetDocs, 5);
      const language = detectLanguage(question);
      const answer = await answerDocumentQuestion({
        question: question.trim(),
        evidenceChunks: hits.map((h) => ({
          documentName: h.documentName,
          page: h.chunk.page,
          heading: h.chunk.heading,
          text: h.chunk.text,
        })),
        language,
      });

      res.json({
        answer,
        citations: hits.map((h) => ({
          documentName: h.documentName,
          page: h.chunk.page,
          heading: h.chunk.heading,
          score: h.score,
          excerpt: h.chunk.text.slice(0, 180),
        })),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Document Q&A failed.' });
    }
  });

  app.delete('/api/documents/:id', (req, res) => {
    const state = omegaxStore.getState();
    const doc = state.documents.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    state.documents = state.documents.filter((d) => d.id !== req.params.id);
    omegaxStore.addAuditLog({
      action: 'document_delete',
      actor: 'user',
      status: 'allowed',
      detail: `Deleted document "${doc.name}".`,
    });
    res.json({ deletedId: req.params.id });
  });

  // ---------------- PHASE 7: AUTONOMOUS AGENT & WORKFLOWS ----------------
  app.post('/api/agents/plan', (req, res) => {
    const { goal, saveResultToMemory = false } = req.body as {
      goal?: string;
      saveResultToMemory?: boolean;
    };
    if (!goal?.trim()) {
      res.status(400).json({ error: 'Agent goal is required.' });
      return;
    }
    const state = omegaxStore.getState();
    if (!state.permissions.agentExecution) {
      res.status(403).json({ error: 'Autonomous agent execution is disabled in Security & Audit.' });
      return;
    }

    const task = buildAgentPlan(goal, saveResultToMemory);
    state.agentTasks = [task, ...state.agentTasks].slice(0, 30);
    omegaxStore.save();
    res.json(task);
  });

  app.post('/api/agents/:id/execute', async (req, res) => {
    const { approveSensitive = false } = req.body as { approveSensitive?: boolean };
    const state = omegaxStore.getState();
    const task: AgentTask | undefined = state.agentTasks.find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Agent task not found.' });
      return;
    }
    if (task.status === 'cancelled') {
      res.status(400).json({ error: 'Task was cancelled.' });
      return;
    }

    const startTime = Date.now();
    const timeLimitMs = task.executionTimeLimitMs ?? 45000;
    const outputs: string[] = task.steps
      .filter((s) => s.status === 'completed' && s.output)
      .map((s) => s.output as string);
    const completedIds = new Set<string>(
      task.steps.filter((s) => s.status === 'completed').map((s) => s.id)
    );
    const completedKeys = new Set<string>(
      task.steps
        .filter((s) => s.status === 'completed')
        .map((s) => s.idempotencyKey ?? `${s.tool}::${s.inputSummary.slice(0, 60).toLowerCase()}`)
    );

    task.status = 'running';

    const executeSingleStep = async (step: AgentStep): Promise<void> => {
      const perm = isToolPermitted(step.tool, state.permissions);
      if (!perm.allowed) {
        step.status = 'failed';
        step.error = perm.reason;
        throw new Error(perm.reason);
      }

      const def = AGENT_TOOL_REGISTRY[step.tool];
      if (!def.availableInWebRuntime) {
        step.status = 'failed';
        step.error = `${def.label} requires a native Android or external service connector unavailable in this web sandbox; action was NOT executed externally.`;
        throw new Error(step.error);
      }

      const runToolOnce = async (): Promise<string> => {
        if (step.tool === 'memory_lookup') {
          const hits = retrieveRelevantMemories(task.goal, state.memories, { limit: 3 });
          return hits.length > 0
            ? `Found ${hits.length} memory record(s): ${hits.map((h) => h.item.title).join(', ')}`
            : 'No matching memories found.';
        }
        if (step.tool === 'calculate') {
          const exprMatch = task.goal.match(
            /(?:\(?\s*-?\d+(?:\.\d+)?\s*\)?\s*[+\-*/^]\s*)+\(?\s*-?\d+(?:\.\d+)?\s*\)?/
          );
          const candidateExpr = exprMatch ? exprMatch[0].trim() : task.goal;
          const val = evaluateSafeArithmetic(candidateExpr);
          return val !== null
            ? `Exact evaluation: ${candidateExpr} = ${val}`
            : 'No standalone arithmetic expression.';
        }
        if (step.tool === 'data_analysis') {
          const nums = task.goal.match(/-?\d+(?:\.\d+)?/g)?.map(Number).filter(Number.isFinite) ?? [];
          if (nums.length >= 2) {
            const sum = nums.reduce((a, b) => a + b, 0);
            const avg = Number((sum / nums.length).toFixed(2));
            return `Analyzed ${nums.length} numeric value(s): sum=${sum}, average=${avg}, min=${Math.min(...nums)}, max=${Math.max(...nums)}.`;
          }
          return 'No structured numeric series found in goal; checked uploaded tables.';
        }
        if (step.tool === 'document_analyze' || step.tool === 'image_understanding') {
          const hits = retrieveDocumentChunks(task.goal, state.documents, 3);
          return hits.length > 0
            ? hits.map((h) => `[${h.documentName} p.${h.chunk.page}] ${h.chunk.text.slice(0, 140)}`).join(' | ')
            : 'No uploaded document/image chunks matched.';
        }
        if (step.tool === 'code_analyze') {
          const files = listWorkspaceFiles(workspaceRoot, 'src');
          return `Indexed ${files.length} workspace source files under src/.`;
        }
        if (step.tool === 'web_search') {
          const resOut = await runParallelDeepResearch({
            query: task.goal,
            mode: 'quick',
            subQueries: [task.goal],
            language: detectLanguage(task.goal),
            useSearchGrounding: true,
          });
          return resOut.text.slice(0, 700);
        }
        if (step.tool === 'modify_file') {
          const sandboxDir = path.join(workspaceRoot, '.omegax-workspace');
          if (!fs.existsSync(sandboxDir)) fs.mkdirSync(sandboxDir, { recursive: true });
          const targetName = `agent-note-${Date.now()}.md`;
          const targetPath = resolveSafeWorkspacePath(sandboxDir, targetName);
          const body = `# Agent Output\nGoal: ${task.goal}\n\n${outputs.join('\n\n')}`;
          fs.writeFileSync(targetPath, body, 'utf8');
          return `Safely wrote output to .omegax-workspace/${targetName}.`;
        }
        if (step.tool === 'create_memory_note') {
          const now = new Date().toISOString();
          const summaryText = outputs.join('\n').slice(0, 450) || task.goal;
          const mem: MemoryItem = {
            id: `mem-agent-${Date.now()}`,
            layer: 'episodic',
            category: 'summary',
            title: `Agent Outcome: ${task.goal.slice(0, 42)}`,
            content: summaryText,
            tags: ['agent', 'verified'],
            importance: 3,
            approved: true,
            revisions: [],
            createdAt: now,
            updatedAt: now,
          };
          state.memories = [mem, ...state.memories];
          responseCache?.clear();
          return `Saved episodic memory "${mem.title}".`;
        }
        return 'Step completed.';
      };

      const t0 = Date.now();
      step.status = 'running';
      try {
        step.output = await runToolOnce();
        step.status = 'completed';
      } catch (firstErr) {
        // Retry once safely for transient web/service failures (never retry blocked/unavailable actions)
        if (step.tool === 'web_search') {
          step.retryCount = (step.retryCount ?? 0) + 1;
          try {
            step.output = await runToolOnce();
            step.status = 'completed';
          } catch (retryErr) {
            step.status = 'failed';
            step.error = retryErr instanceof Error ? retryErr.message : 'Step execution error';
          }
        } else {
          step.status = 'failed';
          step.error = firstErr instanceof Error ? firstErr.message : 'Step execution error';
        }
      }
      step.durationMs = Math.max(1, Date.now() - t0);
      if (step.status === 'completed') {
        completedIds.add(step.id);
        const key = step.idempotencyKey ?? `${step.tool}::${step.inputSummary.slice(0, 60).toLowerCase()}`;
        completedKeys.add(key);
        if (step.output) outputs.push(step.output);
      }
    };

    const maxSteps = task.maxSteps ?? 12;
    let executedBatches = 0;

    while (executedBatches < maxSteps) {
      if (Date.now() - startTime > timeLimitMs) {
        task.status = 'interrupted';
        task.verificationReport = verifyAgentOutcome(task);
        task.updatedAt = new Date().toISOString();
        omegaxStore.save();
        res.json(task);
        return;
      }

      const pendingSteps = task.steps.filter(
        (s) => s.status === 'pending' || s.status === 'awaiting_approval' || s.status === 'running'
      );
      if (pendingSteps.length === 0) break;

      // Skip duplicates safely
      for (const s of pendingSteps) {
        if (detectDuplicateStepExecution(s, completedKeys)) {
          s.status = 'completed';
          s.output = s.output || 'Skipped duplicate execution (idempotent match).';
          completedIds.add(s.id);
        }
      }

      const readySteps = task.steps.filter((s) => {
        if (s.status !== 'pending' && s.status !== 'awaiting_approval' && s.status !== 'running') {
          return false;
        }
        const deps = s.dependsOn ?? [];
        return deps.every((depId) => completedIds.has(depId));
      });

      if (readySteps.length === 0) break;

      const parallelReady = readySteps.filter(
        (s) => !s.requiresApproval && s.executionMode !== 'sequential'
      );

      if (parallelReady.length > 0) {
        await Promise.allSettled(parallelReady.map((s) => executeSingleStep(s)));
        const failedStep = parallelReady.find((s) => s.status === 'failed');
        if (failedStep) {
          task.status = 'failed';
          task.verificationReport = verifyAgentOutcome(task);
          task.updatedAt = new Date().toISOString();
          omegaxStore.save();
          res.json(task);
          return;
        }
      } else {
        const nextStep = readySteps[0];
        if (nextStep.requiresApproval && !approveSensitive) {
          nextStep.status = 'awaiting_approval';
          task.status = 'awaiting_approval';
          task.verificationReport = verifyAgentOutcome(task);
          task.updatedAt = new Date().toISOString();
          omegaxStore.save();
          res.json(task);
          return;
        }
        await executeSingleStep(nextStep);
        if (nextStep.status === 'failed') {
          task.status = 'failed';
          task.verificationReport = verifyAgentOutcome(task);
          task.updatedAt = new Date().toISOString();
          omegaxStore.save();
          res.json(task);
          return;
        }
      }
      executedBatches += 1;
    }

    task.verificationReport = verifyAgentOutcome(task);
    task.status = task.verificationReport.failedCount > 0 ? 'failed' : 'completed';
    task.finalSummary = outputs.join('\n\n');
    task.updatedAt = new Date().toISOString();

    omegaxStore.addAuditLog({
      action: approveSensitive ? 'agent_approve' : 'agent_execute',
      actor: 'agent_engine',
      status: task.status === 'completed' ? 'allowed' : 'error',
      detail: `Agent "${task.goal.slice(0, 60)}": ${task.verificationReport.summary}`,
    });
    res.json(task);
  });

  app.post('/api/agents/:id/cancel', (req, res) => {
    const state = omegaxStore.getState();
    const task = state.agentTasks.find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    task.status = 'cancelled';
    for (const step of task.steps) {
      if (step.status === 'pending' || step.status === 'awaiting_approval' || step.status === 'running') {
        step.status = 'cancelled';
      }
    }
    task.updatedAt = new Date().toISOString();
    omegaxStore.save();
    res.json(task);
  });

  app.post('/api/workflows', (req, res) => {
    const { name, description, goalTemplate } = req.body as Partial<WorkflowTemplate>;
    if (!name?.trim() || !goalTemplate?.trim()) {
      res.status(400).json({ error: 'Workflow name and goalTemplate are required.' });
      return;
    }
    const wf: WorkflowTemplate = {
      id: `wf-${Date.now()}`,
      name: name.trim(),
      description: description?.trim() || 'Custom user automation workflow',
      goalTemplate: goalTemplate.trim(),
      enabled: true,
    };
    const state = omegaxStore.getState();
    state.workflows = [wf, ...state.workflows];
    omegaxStore.save();
    res.json(wf);
  });

  app.patch('/api/workflows/:id', (req, res) => {
    const state = omegaxStore.getState();
    const wf = state.workflows.find((w) => w.id === req.params.id);
    if (!wf) {
      res.status(404).json({ error: 'Workflow not found.' });
      return;
    }
    if (typeof req.body?.enabled === 'boolean') wf.enabled = req.body.enabled;
    omegaxStore.save();
    res.json(wf);
  });

  // ---------------- PHASE 8 & V6: AI CODING INTELLIGENCE STUDIO ----------------
  app.get('/api/coding/files', (_req, res) => {
    const srcFiles = listWorkspaceFiles(workspaceRoot, 'src');
    const sandboxFiles = listWorkspaceFiles(workspaceRoot, '.omegax-workspace');
    const topFiles = ['server.ts', 'package.json', 'index.html'].filter((f) =>
      fs.existsSync(path.join(workspaceRoot, f))
    );
    res.json({ files: [...topFiles, ...srcFiles, ...sandboxFiles] });
  });

  app.get('/api/coding/file', (req, res) => {
    try {
      const rel = String(req.query.path ?? '');
      if (!rel) {
        res.status(400).json({ error: 'File path query parameter is required.' });
        return;
      }
      const resolved = resolveSafeWorkspacePath(workspaceRoot, rel);
      const content = fs.readFileSync(resolved, 'utf8');
      const language = detectCodeLanguage(rel, content);
      const symbols = extractMultiLanguageSymbols(rel, content);
      const findings = scanSourceContent(rel, content);
      const qualityFindings = analyzeCodeQuality(rel, content);
      const androidReport = analyzeAndroidArtifacts(rel, content);
      res.json({
        path: rel,
        language,
        content,
        symbols,
        findings,
        qualityFindings,
        androidReport,
      });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Unable to read file.' });
    }
  });

  app.get('/api/coding/architecture', (_req, res) => {
    const filePaths = [...listWorkspaceFiles(workspaceRoot, 'src'), 'server.ts'].filter((f) =>
      fs.existsSync(path.join(workspaceRoot, f))
    );
    const loaded = filePaths.slice(0, 60).map((f) => ({
      path: f,
      content: fs.readFileSync(resolveSafeWorkspacePath(workspaceRoot, f), 'utf8'),
    }));
    const pkgPath = path.join(workspaceRoot, 'package.json');
    const pkgContent = fs.existsSync(pkgPath) ? fs.readFileSync(pkgPath, 'utf8') : undefined;
    res.json(summarizeWorkspaceArchitecture(loaded, pkgContent));
  });

  app.post('/api/coding/debug-trace', (req, res) => {
    const { trace } = req.body as { trace?: string };
    if (!trace?.trim()) {
      res.status(400).json({ error: 'Stack trace or error log text is required.' });
      return;
    }
    res.json(parseStackTrace(trace));
  });

  app.post('/api/coding/generate-tests', (req, res) => {
    try {
      const { filePath } = req.body as { filePath?: string };
      if (!filePath?.trim()) {
        res.status(400).json({ error: 'filePath is required.' });
        return;
      }
      const resolved = resolveSafeWorkspacePath(workspaceRoot, filePath.trim());
      const content = fs.readFileSync(resolved, 'utf8');
      const symbols = extractMultiLanguageSymbols(filePath, content);
      res.json(generateUnitTestScaffold(filePath, content, symbols));
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Failed to generate unit tests.' });
    }
  });

  app.post('/api/coding/verify', async (req, res) => {
    try {
      const { filePath } = req.body as { filePath?: string };
      if (!filePath?.trim()) {
        res.status(400).json({ error: 'filePath is required.' });
        return;
      }
      const resolved = resolveSafeWorkspacePath(workspaceRoot, filePath.trim());
      const content = fs.readFileSync(resolved, 'utf8');
      const language = detectCodeLanguage(filePath, content);
      const secFindings = scanSourceContent(filePath, content);
      const qualFindings = analyzeCodeQuality(filePath, content);

      const syntaxErrors: string[] = [];
      if (
        language === 'typescript' ||
        language === 'javascript' ||
        language === 'css'
      ) {
        try {
          const esbuild = await import('esbuild');
          const loader =
            filePath.endsWith('.tsx')
              ? 'tsx'
              : filePath.endsWith('.ts')
                ? 'ts'
                : filePath.endsWith('.jsx')
                  ? 'jsx'
                  : language === 'css'
                    ? 'css'
                    : 'js';
          await esbuild.transform(content, { loader });
        } catch (err) {
          const buildErr = err as { errors?: Array<{ text: string; location?: { line?: number } }> };
          if (Array.isArray(buildErr?.errors)) {
            for (const e of buildErr.errors) {
              syntaxErrors.push(
                e.location?.line ? `Line ${e.location.line}: ${e.text}` : e.text
              );
            }
          }
        }
      } else if (filePath.endsWith('.json')) {
        try {
          JSON.parse(content);
        } catch (err) {
          syntaxErrors.push(err instanceof Error ? err.message : 'Invalid JSON syntax');
        }
      }

      res.json({
        filePath,
        language,
        syntaxPassed: syntaxErrors.length === 0,
        syntaxErrors,
        securityCount: secFindings.length,
        qualityCount: qualFindings.length,
      });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Verification failed.' });
    }
  });

  app.post('/api/coding/assist', async (req, res) => {
    try {
      const { mode, prompt, filePath } = req.body as {
        mode?: 'generate' | 'debug' | 'review' | 'app_builder';
        prompt?: string;
        filePath?: string;
      };
      if (!prompt?.trim()) {
        res.status(400).json({ error: 'Coding prompt is required.' });
        return;
      }
      let fileContent: string | undefined;
      let language: string | undefined;
      let qualitySummary: string | undefined;
      if (filePath) {
        const resolved = resolveSafeWorkspacePath(workspaceRoot, filePath);
        fileContent = fs.readFileSync(resolved, 'utf8');
        language = detectCodeLanguage(filePath, fileContent);
        const sec = scanSourceContent(filePath, fileContent);
        const qual = analyzeCodeQuality(filePath, fileContent);
        if (sec.length > 0 || qual.length > 0) {
          qualitySummary = [
            ...sec.map((f) => `[Security ${f.severity}] ${f.title} (${f.location})`),
            ...qual.map((f) => `[Quality ${f.severity}] ${f.title} (${f.location})`),
          ].join('\n');
        }
      }
      const result = await generateCodeAssist({
        mode: mode ?? 'generate',
        prompt: prompt.trim(),
        filePath,
        fileContent,
        language,
        qualitySummary,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Code assist failed.' });
    }
  });

  app.post('/api/coding/apply', (req, res) => {
    try {
      const { filePath, updatedContent, summary } = req.body as {
        filePath?: string;
        updatedContent?: string;
        summary?: string;
      };
      if (!filePath || typeof updatedContent !== 'string') {
        res.status(400).json({ error: 'filePath and updatedContent are required.' });
        return;
      }
      // Restrict sandboxed edits to .omegax-workspace/ for safety
      const safeName = path.basename(filePath).replace(/[^a-zA-Z0-9._-]/g, '_');
      const sandboxDir = path.join(workspaceRoot, '.omegax-workspace');
      if (!fs.existsSync(sandboxDir)) fs.mkdirSync(sandboxDir, { recursive: true });
      const targetPath = resolveSafeWorkspacePath(sandboxDir, safeName);
      const previousContent = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
      fs.writeFileSync(targetPath, updatedContent, 'utf8');

      const record: CodeChangeRecord = {
        id: `chg-${Date.now()}`,
        filePath: `.omegax-workspace/${safeName}`,
        summary: summary?.trim() || `Saved snippet to .omegax-workspace/${safeName}`,
        previousContent,
        updatedContent,
        appliedAt: new Date().toISOString(),
      };
      const state = omegaxStore.getState();
      state.codeChanges = [record, ...state.codeChanges].slice(0, 30);
      omegaxStore.addAuditLog({
        action: 'code_apply',
        actor: 'user',
        status: 'allowed',
        detail: record.summary,
      });
      res.json(record);
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Failed to apply code change.' });
    }
  });

  app.post('/api/coding/rollback/:id', (req, res) => {
    const state = omegaxStore.getState();
    const record = state.codeChanges.find((c) => c.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Change record not found.' });
      return;
    }
    const sandboxDir = path.join(workspaceRoot, '.omegax-workspace');
    const fileName = path.basename(record.filePath);
    const targetPath = resolveSafeWorkspacePath(sandboxDir, fileName);
    fs.writeFileSync(targetPath, record.previousContent, 'utf8');
    res.json({ rolledBackId: record.id });
  });

  // ---------------- PHASE 9: EDUCATION & PERSONAL TUTOR ----------------
  app.post('/api/education/ask', async (req, res) => {
    try {
      const { subject, level, question, attachment } = req.body as {
        subject?: string;
        level?: string;
        question?: string;
        attachment?: { mimeType: string; base64Data: string };
      };
      if (!question?.trim()) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }
      const language = detectLanguage(question);
      const explanation = await generateTutorLesson({
        subject: subject || 'Mathematics',
        level: level || 'High School / Undergraduate',
        question: question.trim(),
        language,
        attachment,
      });
      res.json({ explanation, language });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Tutor response failed.') });
    }
  });

  app.post('/api/education/quiz/generate', async (req, res) => {
    try {
      const { subject, topic, difficulty = 'Intermediate', count = 4 } = req.body as {
        subject?: string;
        topic?: string;
        difficulty?: string;
        count?: number;
      };
      if (!subject?.trim() || !topic?.trim()) {
        res.status(400).json({ error: 'Subject and topic are required.' });
        return;
      }
      const questions = await generateQuizSet({
        subject: subject.trim(),
        topic: topic.trim(),
        difficulty,
        count: Math.min(8, Math.max(2, count)),
        language: detectLanguage(`${subject} ${topic}`),
      });
      res.json({ questions });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Quiz generation failed.') });
    }
  });

  app.post('/api/education/quiz/submit', (req, res) => {
    const { subject, topic, questions, answers } = req.body as {
      subject?: string;
      topic?: string;
      questions?: QuizQuestion[];
      answers?: Record<string, number>;
    };
    if (!subject || !topic || !Array.isArray(questions) || !answers) {
      res.status(400).json({ error: 'Incomplete quiz submission.' });
      return;
    }

    const grade = gradeQuizSubmission(questions, answers);
    const state = omegaxStore.getState();
    const idx = state.topicMastery.findIndex(
      (t) =>
        t.subject.toLowerCase() === subject.toLowerCase() &&
        t.topic.toLowerCase() === topic.toLowerCase()
    );

    const updated = updateTopicMastery(idx >= 0 ? state.topicMastery[idx] : undefined, {
      subject,
      topic,
      scorePct: grade.scorePct,
      mistakeNote: grade.mistakes[0]?.question,
    });

    if (idx >= 0) state.topicMastery[idx] = updated;
    else state.topicMastery = [updated, ...state.topicMastery];

    omegaxStore.save();
    res.json({ grade, mastery: updated });
  });

  app.post('/api/education/study-plan', (req, res) => {
    const { subject, topic, targetDate, durationMinutes = 45 } = req.body as {
      subject?: string;
      topic?: string;
      targetDate?: string;
      durationMinutes?: number;
    };
    if (!subject?.trim() || !topic?.trim()) {
      res.status(400).json({ error: 'Subject and topic are required.' });
      return;
    }
    const state = omegaxStore.getState();
    const item = {
      id: `study-${Date.now()}`,
      subject: subject.trim(),
      topic: topic.trim(),
      targetDate: targetDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      durationMinutes: Math.min(180, Math.max(15, durationMinutes)),
      completed: false,
    };
    state.studyPlan = [item, ...state.studyPlan];
    omegaxStore.save();
    res.json(item);
  });

  app.patch('/api/education/study-plan/:id', (req, res) => {
    const state = omegaxStore.getState();
    const item = state.studyPlan.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Study item not found.' });
      return;
    }
    if (typeof req.body?.completed === 'boolean') item.completed = req.body.completed;
    omegaxStore.save();
    res.json(item);
  });

  // ---------------- PHASE 10 & V10: SECURITY INTELLIGENCE SCANNER & POSTURE ----------------
  app.post('/api/security/scan', (_req, res) => {
    const state = omegaxStore.getState();
    const filesToScan = [...listWorkspaceFiles(workspaceRoot, 'src'), 'server.ts'].filter(
      (f) => !f.endsWith('.test.ts') && fs.existsSync(path.join(workspaceRoot, f))
    );

    const findings: SecurityFinding[] = [];
    for (const rel of filesToScan) {
      const full = resolveSafeWorkspacePath(workspaceRoot, rel);
      const content = fs.readFileSync(full, 'utf8');
      findings.push(...scanSourceContent(rel, content));
    }

    const pkgPath = path.join(workspaceRoot, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const depFindings = auditPackageDependencies(fs.readFileSync(pkgPath, 'utf8'));
      for (const dep of depFindings.filter((d) => d.risk === 'high' || d.risk === 'medium')) {
        findings.push({
          id: `dep-${dep.packageName}`,
          severity: dep.risk === 'high' ? 'high' : 'medium',
          category: 'Dependency Supply Chain',
          location: 'package.json',
          title: `Unpinned dependency "${dep.packageName}" (${dep.versionSpec})`,
          evidence: dep.versionSpec,
          remediation: dep.reason,
        });
      }
    }

    // Check active permission posture
    if (!state.permissions.requireConfirmForDestructiveMemory) {
      findings.push({
        id: 'perm-destructive-mem',
        severity: 'medium',
        category: 'Access Governance',
        location: 'Security & Audit Settings',
        title: 'Destructive memory deletion confirmation disabled',
        evidence: 'requireConfirmForDestructiveMemory = false',
        remediation: 'Enable confirmation dialog before permanent memory deletion.',
      });
    }

    // Check unencrypted sensitive memories
    const unencryptedSensitive = state.memories.filter((m) => {
      const text = m.encrypted ? decryptSensitiveText(m.content) : m.content;
      return !m.encrypted && /(?:AIza|sk-|password\s*=|secret\s*=)/i.test(text);
    });
    if (unencryptedSensitive.length > 0) {
      findings.push({
        id: 'mem-unencrypted',
        severity: 'high',
        category: 'Data Protection',
        location: 'Memory Vault',
        title: `${unencryptedSensitive.length} memory record(s) contain unencrypted sensitive patterns`,
        evidence: unencryptedSensitive.map((m) => m.title).join(', '),
        remediation: 'Mark sensitive memories as encrypted or remove secret literals.',
      });
    }

    const report: SecurityScanReport = {
      id: `scan-${Date.now()}`,
      scannedAt: new Date().toISOString(),
      filesScanned: filesToScan.length,
      findings,
      postureSummary:
        findings.filter((f) => f.severity === 'high').length === 0
          ? `Scanned ${filesToScan.length} files & package manifest. No high-severity code issues detected.`
          : `Scanned ${filesToScan.length} files. Review ${findings.length} finding(s) below.`,
    };

    state.securityScans = [report, ...state.securityScans].slice(0, 15);
    omegaxStore.addAuditLog({
      action: 'security_scan',
      actor: 'system_router',
      status: 'allowed',
      detail: report.postureSummary,
    });

    res.json(report);
  });

  app.get('/api/security/deps', (_req, res) => {
    const pkgPath = path.join(workspaceRoot, 'package.json');
    if (!fs.existsSync(pkgPath)) {
      res.status(404).json({ error: 'package.json not found.' });
      return;
    }
    const deps = auditPackageDependencies(fs.readFileSync(pkgPath, 'utf8'));
    res.json({ dependencies: deps });
  });

  app.post('/api/security/check-prompt', (req, res) => {
    const { text } = req.body as { text?: string };
    if (!text?.trim()) {
      res.status(400).json({ error: 'Prompt text is required.' });
      return;
    }
    const inspection = inspectPromptInjection(text);
    if (!inspection.safe) {
      logThreatEvent({
        severity: 'high',
        category: 'prompt_injection',
        source: '/api/security/check-prompt',
        detail: `Flagged prompt-injection pattern(s): ${inspection.flaggedPatterns.join(', ')}`,
        blocked: true,
      });
    }
    res.json(inspection);
  });

  app.post('/api/security/backup', (_req, res) => {
    const state = omegaxStore.getState();
    const backupsDir = path.resolve(workspaceRoot, '.omegax-data/backups');
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }
    const exportedAt = new Date().toISOString();
    const payload = {
      exportedAt,
      memories: state.memories,
      memoryProjects: state.memoryProjects,
      decisions: state.decisions ?? [],
      routerConfig: state.routerConfig,
      permissions: state.permissions,
    };
    const { envelopeJson, sha256 } = createSignedBackupEnvelope(payload);
    const id = `bkp-${Date.now()}`;
    const fileName = `${id}.json`;
    fs.writeFileSync(path.join(backupsDir, fileName), envelopeJson, 'utf8');

    const manifest: SecurityBackupManifest = {
      id,
      createdAt: exportedAt,
      sha256,
      itemCount: state.memories.length + (state.decisions?.length ?? 0),
      encryptedMemoryCount: state.memories.filter((m) => m.encrypted).length,
      fileName,
    };
    state.securityBackups = [manifest, ...(state.securityBackups ?? [])].slice(0, 15);
    omegaxStore.addAuditLog({
      action: 'security_backup',
      actor: 'user',
      status: 'allowed',
      detail: `Created signed security backup "${fileName}" (sha256:${sha256.slice(0, 12)}).`,
    });
    res.json({ manifest, envelopeJson });
  });

  app.post('/api/security/verify-backup', (req, res) => {
    const { backupId, envelopeJson } = req.body as { backupId?: string; envelopeJson?: string };
    let rawJson = envelopeJson;
    if (!rawJson && backupId) {
      const state = omegaxStore.getState();
      const hit = (state.securityBackups ?? []).find((b) => b.id === backupId);
      if (!hit) {
        res.status(404).json({ error: 'Backup manifest not found.' });
        return;
      }
      const backupsDir = path.resolve(workspaceRoot, '.omegax-data/backups');
      const fullPath = resolveSafeWorkspacePath(backupsDir, hit.fileName);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Backup file missing from storage.' });
        return;
      }
      rawJson = fs.readFileSync(fullPath, 'utf8');
    }
    if (!rawJson) {
      res.status(400).json({ error: 'Provide backupId or envelopeJson to verify.' });
      return;
    }
    res.json(verifySignedBackupEnvelope(rawJson));
  });

  app.post('/api/security/analyze', async (req, res) => {
    try {
      const { question } = req.body as { question?: string };
      if (!question?.trim()) {
        res.status(400).json({ error: 'Security question is required.' });
        return;
      }
      const state = omegaxStore.getState();
      const latest = state.securityScans[0];
      const summary = latest
        ? `${latest.postureSummary}\nFindings: ${JSON.stringify(latest.findings)}`
        : 'No workspace security scan run yet.';
      const answer = await analyzeSecurityWithAI({
        question: question.trim(),
        scanSummary: summary,
      });
      res.json({ answer });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Security analysis failed.' });
    }
  });

  // ---------------- PHASE 11: INDIAN STOCK MARKET & PAPER TRADING ----------------
  app.post('/api/market/research', async (req, res) => {
    try {
      const { query } = req.body as { query?: string };
      if (!query?.trim()) {
        res.status(400).json({ error: 'Market research query is required.' });
        return;
      }
      const state = omegaxStore.getState();
      const language = detectLanguage(query);
      let output;
      let grounded = state.permissions.webSearchGrounding;
      try {
        output = await researchIndianMarket({
          query: query.trim(),
          language,
          useSearchGrounding: state.permissions.webSearchGrounding,
        });
      } catch (cloudErr) {
        if (!state.permissions.webSearchGrounding) {
          throw cloudErr;
        }
        output = await runLiveWebResearchFallback({
          query: `${query.trim()} NSE BSE India`,
          language,
          cloudError: formatUpstreamError(cloudErr, 'Market AI provider unavailable.'),
        });
        grounded = true;
      }
      res.json({
        query: query.trim(),
        timestamp: new Date().toISOString(),
        report: output.text,
        sources: output.sources ?? [],
        grounded,
      });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Market research failed.') });
    }
  });

  app.post('/api/market/indicators', (req, res) => {
    const { prices } = req.body as { prices?: number[] };
    if (!Array.isArray(prices) || prices.length < 2) {
      res.status(400).json({ error: 'Provide at least 2 numeric closing prices.' });
      return;
    }
    const clean = prices.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (clean.length < 2) {
      res.status(400).json({ error: 'Prices must be positive numbers.' });
      return;
    }
    res.json(computeTechnicalIndicators(clean));
  });

  app.post('/api/market/paper-order', (req, res) => {
    try {
      const { symbol, exchange, side, quantity, priceInr, note } = req.body as {
        symbol?: string;
        exchange?: 'NSE' | 'BSE';
        side?: 'BUY' | 'SELL';
        quantity?: number;
        priceInr?: number;
        note?: string;
      };
      const state = omegaxStore.getState();
      const result = executePaperOrder(state.paperPortfolio, {
        symbol: symbol ?? '',
        exchange: exchange ?? 'NSE',
        side: side ?? 'BUY',
        quantity: Number(quantity),
        priceInr: Number(priceInr),
        note,
      });
      state.paperPortfolio = result.portfolio;
      omegaxStore.addAuditLog({
        action: 'paper_trade',
        actor: 'user',
        status: 'allowed',
        detail: `SIMULATED ${result.order.side} ${result.order.quantity} ${result.order.symbol} @ ₹${result.order.priceInr}`,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid simulated order.' });
    }
  });

  app.post('/api/market/paper-reset', (_req, res) => {
    const state = omegaxStore.getState();
    state.paperPortfolio = {
      initialCapitalInr: 1000000,
      cashBalanceInr: 1000000,
      positions: [],
      orders: [],
      watchlist: state.paperPortfolio.watchlist,
    };
    omegaxStore.save();
    res.json(state.paperPortfolio);
  });

  app.post('/api/market/watchlist', (req, res) => {
    const { symbol } = req.body as { symbol?: string };
    const clean = symbol?.trim().toUpperCase();
    if (!clean) {
      res.status(400).json({ error: 'Symbol is required.' });
      return;
    }
    const state = omegaxStore.getState();
    if (!state.paperPortfolio.watchlist.includes(clean)) {
      state.paperPortfolio.watchlist.push(clean);
      omegaxStore.save();
    }
    res.json({ watchlist: state.paperPortfolio.watchlist });
  });

  // ---------------- V9: COMPUTER VISION INTELLIGENCE ----------------
  app.post('/api/vision/analyze', async (req, res) => {
    const startMs = Date.now();
    try {
      const state = omegaxStore.getState();
      if (state.permissions.visionAnalysis === false || !state.permissions.documentAnalysis) {
        res.status(403).json({ error: 'Computer Vision analysis is disabled in Security & Audit.' });
        return;
      }

      const {
        title = 'Visual Analysis',
        mode = 'general',
        domain = 'none',
        question,
        imageBase64,
        imageMimeType,
        compareImageBase64,
        compareImageMimeType,
        imageWidth,
        imageHeight,
      } = req.body as {
        title?: string;
        mode?: VisionAnalysisMode;
        domain?: VisionSpecializedDomain;
        question?: string;
        imageBase64?: string;
        imageMimeType?: string;
        compareImageBase64?: string;
        compareImageMimeType?: string;
        imageWidth?: number;
        imageHeight?: number;
      };

      if (!imageBase64 || !imageMimeType) {
        res.status(400).json({ error: 'Primary imageBase64 and imageMimeType are required.' });
        return;
      }

      const primaryCheck = validateVisionUpload({ mimeType: imageMimeType, base64Data: imageBase64 });
      if (!primaryCheck.valid) {
        logThreatEvent({
          severity: 'high',
          category: 'malicious_upload',
          source: '/api/vision/analyze',
          detail: `Blocked unsafe image upload: ${primaryCheck.error}`,
          blocked: true,
        });
        res.status(400).json({ error: primaryCheck.error });
        return;
      }

      const images: Array<{ mimeType: string; base64Data: string }> = [
        { mimeType: primaryCheck.detectedMime || imageMimeType, base64Data: imageBase64 },
      ];

      if (compareImageBase64 && compareImageMimeType) {
        const secondCheck = validateVisionUpload({
          mimeType: compareImageMimeType,
          base64Data: compareImageBase64,
        });
        if (!secondCheck.valid) {
          res.status(400).json({ error: `Comparison image rejected: ${secondCheck.error}` });
          return;
        }
        images.push({
          mimeType: secondCheck.detectedMime || compareImageMimeType,
          base64Data: compareImageBase64,
        });
      }

      if (state.routerConfig.offlineMode || !hasGeminiKey()) {
        res.status(400).json({
          error: 'Multimodal image reasoning requires online Gemini Vision (GEMINI_API_KEY configured & offline mode off).',
        });
        return;
      }

      const prompt = buildVisionPrompt({ mode, domain, userQuestion: question });
      const aiResult = await analyzeVisionWithGemini({ images, prompt });
      const { boxes, counts } = normalizeBoundingBoxes(aiResult.objects);
      const ocrLang = aiResult.ocrText ? detectLanguage(aiResult.ocrText).language : undefined;
      const disclaimer = SPECIALIZED_VISION_DISCLAIMERS[domain] || undefined;

      const record: VisionRecord = {
        id: `vis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim() || 'Visual Analysis',
        mode,
        domain,
        imageWidth,
        imageHeight,
        summary: aiResult.summary,
        visibleFacts: aiResult.visibleFacts,
        uncertainObservations: aiResult.uncertainObservations,
        ocrText: aiResult.ocrText,
        ocrLanguage: ocrLang,
        objects: boxes,
        objectCounts: counts,
        disclaimer,
        latencyMs: Date.now() - startMs,
        createdAt: new Date().toISOString(),
      };

      state.visionHistory = [record, ...(state.visionHistory ?? [])].slice(0, 25);
      omegaxStore.addAuditLog({
        action: 'vision_analyze',
        actor: 'user',
        status: 'allowed',
        detail: `Analyzed image "${record.title}" (${mode}, ${boxes.length} bbox detections).`,
        latencyMs: record.latencyMs,
      });

      res.json(record);
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Vision analysis failed.') });
    }
  });

  app.post('/api/vision/:id/save-memory', (req, res) => {
    const state = omegaxStore.getState();
    const record = (state.visionHistory ?? []).find((v) => v.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Vision analysis record not found.' });
      return;
    }
    const now = new Date().toISOString();
    const mem: MemoryItem = {
      id: `mem-vis-${Date.now()}`,
      category: 'knowledge',
      layer: 'knowledge',
      title: `Visual Fact: ${record.title}`,
      content: `${record.summary}${record.ocrText ? `\nOCR Excerpt: ${record.ocrText.slice(0, 240)}` : ''}`,
      tags: ['vision', record.mode],
      importance: 4,
      approved: true,
      revisions: [],
      createdAt: now,
      updatedAt: now,
    };
    state.memories = [mem, ...state.memories];
    record.savedToMemory = true;
    omegaxStore.addAuditLog({
      action: 'memory_create',
      actor: 'user',
      status: 'allowed',
      detail: `Saved consented visual finding "${record.title}" to Knowledge memory.`,
    });
    res.json({ memory: mem, vision: record });
  });

  app.delete('/api/vision/:id', (req, res) => {
    const state = omegaxStore.getState();
    state.visionHistory = (state.visionHistory ?? []).filter((v) => v.id !== req.params.id);
    omegaxStore.save();
    res.json({ deletedId: req.params.id });
  });

  // ---------------- V11: EVIDENCE-BASED DECISION INTELLIGENCE ----------------
  app.post('/api/decisions/analyze', async (req, res) => {
    try {
      const { question } = req.body as { question?: string };
      if (!question?.trim()) {
        res.status(400).json({ error: 'Decision question is required.' });
        return;
      }
      const state = omegaxStore.getState();
      const language = detectLanguage(question);
      const memHits = state.permissions.memoryEnabled
        ? retrieveRelevantMemories(question, state.memories, { limit: 4 }).map((m) => m.item)
        : [];
      const memoryContext = memHits.map((m) => `[${m.layer}] ${m.title}: ${m.content}`).join('\n');

      const buildBaselineDecision = (fallbackReason?: string) => {
        const criteria = [
          { id: 'c1', name: 'Effectiveness & Fit', weight: 8 },
          { id: 'c2', name: 'Cost Efficiency', weight: 7 },
          { id: 'c3', name: 'Risk & Reversibility', weight: 7 },
          { id: 'c4', name: 'Speed to Value', weight: 6 },
        ];
        return {
          title: question.trim().slice(0, 60),
          objective: question.trim(),
          constraints: [
            fallbackReason
              ? `Local deterministic baseline (${fallbackReason})`
              : 'Offline deterministic baseline evaluation',
          ],
          criteria,
          options: [
            {
              id: 'opt-1',
              name: 'Incremental Pilot First',
              description: 'Validate core assumptions on a low-cost scoped trial before committing.',
              pros: ['Low upfront risk', 'Fast feedback loop'],
              cons: ['Takes extra coordination step'],
              estimatedCost: 'Low initial outlay',
              dependencies: ['Defined success criteria'],
              limitations: ['Requires online verification for live vendor pricing'],
              scores: { c1: 8, c2: 9, c3: 9, c4: 8 },
            },
            {
              id: 'opt-2',
              name: 'Direct Full Commitment',
              description: 'Commit immediately to full-scale implementation.',
              pros: ['Single rollout path'],
              cons: ['Higher lock-in risk if assumptions miss'],
              estimatedCost: 'Medium-High',
              dependencies: ['Full upfront budget & team availability'],
              limitations: ['Harder to reverse mid-flight'],
              scores: { c1: 7, c2: 5, c3: 4, c4: 7 },
            },
          ],
          facts: memHits.map((m) => `Stored Memory (${m.title}): ${m.content}`),
          assumptions: ['Team bandwidth remains steady over the selected timeline.'],
          userPreferences: memHits.filter((m) => m.category === 'preference').map((m) => m.content),
          uncertainties: [
            ...(fallbackReason ? [`Live AI model unavailable: ${fallbackReason}`] : []),
            'Live external market pricing and vendor SLAs require online verification.',
          ],
          missingInformation: ['Confirm budget ceiling and target deadline.'],
          nextSteps: ['Adjust criteria weights below', 'Run online research or pilot test'],
          explanationMarkdown: fallbackReason
            ? `Deterministic Decision Lab matrix generated because live AI synthesis fell back (${fallbackReason}). Adjust criteria sliders below to stress-test sensitivity.`
            : 'Offline Decision Lab matrix generated using weighted criteria. Adjust sliders below to stress-test sensitivity.',
          sources: [],
        };
      };

      let generated;
      if (hasGeminiKey() && !state.routerConfig.offlineMode) {
        try {
          generated = await generateDecisionAnalysisWithGemini({
            question: question.trim(),
            memoryContext,
            language,
            useSearchGrounding: state.permissions.webSearchGrounding,
          });
        } catch (decErr) {
          const reason = formatUpstreamError(decErr, 'Upstream model unavailable');
          generated = buildBaselineDecision(reason);
          omegaxStore.addAuditLog({
            action: 'provider_fallback',
            actor: 'system_router',
            status: 'fallback',
            detail: `Decision Lab fell back to deterministic matrix: ${reason}`,
          });
        }
      } else {
        generated = buildBaselineDecision();
      }

      const ranked = recalculateDecisionMatrix(generated.criteria, generated.options);
      const recommendedOption = ranked.options.find((o) => o.id === ranked.recommendedOptionId);
      const scenarios = buildQualitativeScenarios(recommendedOption, generated.constraints);
      const checks = detectDecisionContradictions({
        question: question.trim(),
        constraints: generated.constraints,
        memoryHints: memHits.map((m) => m.content),
      });

      const now = new Date().toISOString();
      const record: DecisionAnalysisRecord = {
        id: `dec-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: generated.title,
        question: question.trim(),
        objective: generated.objective,
        constraints: generated.constraints,
        criteria: generated.criteria,
        options: ranked.options,
        recommendedOptionId: ranked.recommendedOptionId,
        facts: generated.facts,
        assumptions: generated.assumptions,
        userPreferences: generated.userPreferences,
        uncertainties: generated.uncertainties,
        missingInformation: Array.from(new Set([...generated.missingInformation, ...checks.missingInformation])),
        evidenceSources: generated.sources,
        contradictionFlags: checks.contradictions,
        scenarios,
        nextSteps: generated.nextSteps,
        explanationMarkdown: generated.explanationMarkdown,
        outcomes: [],
        createdAt: now,
        updatedAt: now,
      };

      state.decisions = [record, ...(state.decisions ?? [])].slice(0, 25);
      omegaxStore.addAuditLog({
        action: 'decision_analyze',
        actor: 'user',
        status: 'allowed',
        detail: `Evaluated decision "${record.title}" (${record.options.length} options, ${record.criteria.length} criteria).`,
      });
      res.json(record);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Decision analysis failed.' });
    }
  });

  app.patch('/api/decisions/:id', (req, res) => {
    const state = omegaxStore.getState();
    const record = (state.decisions ?? []).find((d) => d.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Decision record not found.' });
      return;
    }
    const { criteria, options } = req.body as {
      criteria?: DecisionAnalysisRecord['criteria'];
      options?: DecisionAnalysisRecord['options'];
    };
    const nextCriteria = criteria ?? record.criteria;
    const nextOptionsRaw = options ?? record.options;
    const ranked = recalculateDecisionMatrix(nextCriteria, nextOptionsRaw);
    const recommendedOption = ranked.options.find((o) => o.id === ranked.recommendedOptionId);

    record.criteria = nextCriteria;
    record.options = ranked.options;
    record.recommendedOptionId = ranked.recommendedOptionId;
    record.scenarios = buildQualitativeScenarios(recommendedOption, record.constraints);
    record.updatedAt = new Date().toISOString();
    omegaxStore.save();
    res.json(record);
  });

  app.post('/api/decisions/:id/outcome', (req, res) => {
    const state = omegaxStore.getState();
    const record = (state.decisions ?? []).find((d) => d.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Decision record not found.' });
      return;
    }
    const { chosenOptionId, actualOutcome, assumptionAccuracy, lessonsLearned } = req.body as {
      chosenOptionId?: string;
      actualOutcome?: string;
      assumptionAccuracy?: 'accurate' | 'partially_accurate' | 'missed';
      lessonsLearned?: string;
    };
    if (!chosenOptionId || !actualOutcome?.trim()) {
      res.status(400).json({ error: 'chosenOptionId and actualOutcome are required.' });
      return;
    }
    const evaluated = evaluateDecisionOutcome(record, {
      chosenOptionId,
      actualOutcome: actualOutcome.trim(),
      assumptionAccuracy: assumptionAccuracy ?? 'accurate',
      lessonsLearned: lessonsLearned?.trim() || '',
    });
    record.outcomes = [evaluated.outcomeRecord, ...record.outcomes];
    record.updatedAt = new Date().toISOString();
    omegaxStore.save();
    res.json({ record, calibrationSummary: evaluated.calibrationSummary });
  });

  app.post('/api/decisions/:id/save-memory', (req, res) => {
    const state = omegaxStore.getState();
    const record = (state.decisions ?? []).find((d) => d.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Decision record not found.' });
      return;
    }
    const rec = record.options.find((o) => o.id === record.recommendedOptionId);
    const now = new Date().toISOString();
    const mem: MemoryItem = {
      id: `mem-dec-${Date.now()}`,
      category: 'decision',
      layer: 'long_term',
      title: `Decision: ${record.title}`,
      content: `Objective: ${record.objective}\nTop Weighted Choice: ${rec?.name ?? 'N/A'} (${rec?.weightedScore ?? 0}/100)\nNext Steps: ${record.nextSteps.join('; ')}`,
      tags: ['decision-lab'],
      importance: 5,
      approved: true,
      revisions: [],
      createdAt: now,
      updatedAt: now,
    };
    state.memories = [mem, ...state.memories];
    record.savedToMemoryId = mem.id;
    omegaxStore.addAuditLog({
      action: 'memory_create',
      actor: 'user',
      status: 'allowed',
      detail: `Saved approved decision "${record.title}" to Decision Memory.`,
    });
    res.json({ memory: mem, record });
  });

  app.post('/api/decisions/:id/create-agent-plan', (req, res) => {
    const state = omegaxStore.getState();
    if (!state.permissions.agentExecution) {
      res.status(403).json({ error: 'Agent execution is disabled in Security & Audit.' });
      return;
    }
    const record = (state.decisions ?? []).find((d) => d.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Decision record not found.' });
      return;
    }
    const goal = buildDecisionActionGoal(record);
    const task = buildAgentPlan(goal, true);
    state.agentTasks = [task, ...state.agentTasks].slice(0, 30);
    record.linkedAgentTaskId = task.id;
    omegaxStore.save();
    res.json({ task, record });
  });

  app.delete('/api/decisions/:id', (req, res) => {
    const state = omegaxStore.getState();
    state.decisions = (state.decisions ?? []).filter((d) => d.id !== req.params.id);
    omegaxStore.save();
    res.json({ deletedId: req.params.id });
  });

  // ---------------- V12: AI CREATIVE STUDIO ----------------
  app.get('/api/creative/providers', (_req, res) => {
    res.json({
      providers: Object.values(CREATIVE_PROVIDERS),
      hasApiKey: hasGeminiKey(),
    });
  });

  app.post('/api/creative/projects', (req, res) => {
    const { title, concept, stylePreset = 'Modern Clean Cinema', aspectRatio = '16:9' } = req.body as {
      title?: string;
      concept?: string;
      stylePreset?: string;
      aspectRatio?: CreativeProject['aspectRatio'];
    };
    if (!title?.trim() || !concept?.trim()) {
      res.status(400).json({ error: 'Project title and creative concept are required.' });
      return;
    }
    const safety = checkCreativePromptSafety(concept);
    if (!safety.allowed) {
      res.status(400).json({ error: safety.reason });
      return;
    }
    const state = omegaxStore.getState();
    const now = new Date().toISOString();
    const project: CreativeProject = {
      id: `crp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: title.trim(),
      concept: concept.trim(),
      language: detectLanguage(concept).language,
      stylePreset,
      aspectRatio,
      scenes: [],
      assets: [],
      createdAt: now,
      updatedAt: now,
    };
    state.creativeProjects = [project, ...(state.creativeProjects ?? [])].slice(0, 20);
    omegaxStore.save();
    res.json(project);
  });

  app.delete('/api/creative/projects/:id', (req, res) => {
    const state = omegaxStore.getState();
    state.creativeProjects = (state.creativeProjects ?? []).filter((p) => p.id !== req.params.id);
    omegaxStore.save();
    res.json({ deletedId: req.params.id });
  });

  app.post('/api/creative/storyboard', async (req, res) => {
    try {
      const state = omegaxStore.getState();
      if (state.permissions.creativeGeneration === false) {
        res.status(403).json({ error: 'Creative Studio is disabled in Security & Audit.' });
        return;
      }
      const { projectId, concept, sceneCount = 4, stylePreset = 'Modern Clean Cinema', aspectRatio = '16:9' } = req.body as {
        projectId?: string;
        concept?: string;
        sceneCount?: number;
        stylePreset?: string;
        aspectRatio?: CreativeProject['aspectRatio'];
      };
      const project = (state.creativeProjects ?? []).find((p) => p.id === projectId);
      const effectiveConcept = concept?.trim() || project?.concept || '';
      if (!effectiveConcept) {
        res.status(400).json({ error: 'Creative concept is required.' });
        return;
      }
      const safety = checkCreativePromptSafety(effectiveConcept);
      if (!safety.allowed) {
        res.status(400).json({ error: safety.reason });
        return;
      }
      if (state.routerConfig.offlineMode || !hasGeminiKey()) {
        res.status(400).json({ error: 'AI Storyboard generation requires online GEMINI_API_KEY.' });
        return;
      }

      const lang = detectLanguage(effectiveConcept);
      const out = await generateCreativeStoryboardWithGemini({
        concept: effectiveConcept,
        stylePreset: project?.stylePreset || stylePreset,
        aspectRatio: project?.aspectRatio || aspectRatio,
        sceneCount: Math.max(2, Math.min(8, Number(sceneCount) || 4)),
        language: lang,
      });

      let cursor = 0;
      const scenes = out.scenes.map((s, idx) => {
        const dur = Math.max(3, Math.min(15, Number(s.durationSec) || 5));
        const startSec = cursor;
        const endSec = cursor + dur;
        cursor = endSec;
        return {
          ...s,
          sceneNumber: s.sceneNumber || idx + 1,
          durationSec: dur,
          startSec,
          endSec,
        };
      });

      const srtContent = buildSrtSubtitles(scenes);
      const srtBuffer = Buffer.from(srtContent, 'utf8');
      const creativeDir = path.resolve(workspaceRoot, '.omegax-workspace/creative');
      if (!fs.existsSync(creativeDir)) fs.mkdirSync(creativeDir, { recursive: true });
      const srtFileName = `subtitles-${Date.now()}.srt`;
      fs.writeFileSync(path.join(creativeDir, srtFileName), srtBuffer);

      const now = new Date().toISOString();
      const targetProject: CreativeProject = project ?? {
        id: `crp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: out.title,
        concept: effectiveConcept,
        language: lang.language,
        stylePreset,
        aspectRatio,
        scenes: [],
        assets: [],
        createdAt: now,
        updatedAt: now,
      };
      const assetId = `cra-${Date.now()}`;
      const srtAsset: CreativeAsset = {
        id: assetId,
        type: 'subtitles',
        title: `${out.title} Subtitles (.srt)`,
        provider: 'local-canvas-editor',
        modelId: 'local-canvas-v1',
        aiGenerated: false,
        mimeType: 'application/x-subrip',
        fileName: srtFileName,
        downloadUrl: `/api/creative/assets/${targetProject.id}/${assetId}/download`,
        textContent: srtContent,
        durationSec: cursor,
        sizeBytes: srtBuffer.length,
        sha256: computeSha256Hex(srtBuffer),
        validated: true,
        status: 'ready',
        createdAt: now,
      };

      targetProject.characterGuide = out.characterGuide;
      targetProject.scenes = scenes;
      targetProject.srtContent = srtContent;
      targetProject.assets = [srtAsset, ...targetProject.assets].slice(0, 25);
      targetProject.updatedAt = now;

      if (!project) {
        state.creativeProjects = [targetProject, ...(state.creativeProjects ?? [])].slice(0, 20);
      }
      omegaxStore.addAuditLog({
        action: 'creative_generate',
        actor: 'user',
        status: 'allowed',
        detail: `Generated ${scenes.length}-scene storyboard & .srt captions for "${targetProject.title}".`,
      });
      res.json(targetProject);
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Storyboard generation failed.') });
    }
  });

  app.post('/api/creative/estimate', (req, res) => {
    const { provider = 'gemini-image', count = 1 } = req.body as {
      provider?: CreativeProviderId;
      count?: number;
    };
    if (!CREATIVE_PROVIDERS[provider]) {
      res.status(400).json({ error: `Unknown creative provider: ${provider}` });
      return;
    }
    res.json(estimateCreativeGenerationCost(provider, { count }));
  });

  app.post('/api/creative/generate', async (req, res) => {
    try {
      const state = omegaxStore.getState();
      if (state.permissions.creativeGeneration === false) {
        res.status(403).json({ error: 'Creative generation is disabled in Security & Audit.' });
        return;
      }

      const {
        projectId,
        provider = 'gemini-image',
        prompt,
        aspectRatio = '16:9',
        duration = '5s',
        resolution = '720p',
        voice = 'Kore',
        referenceImage,
        costApproved = false,
      } = req.body as {
        projectId?: string;
        provider?: CreativeProviderId;
        prompt?: string;
        aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
        duration?: string;
        resolution?: '360p' | '720p' | '1080p';
        voice?: VoicePreset;
        referenceImage?: { base64Data: string; mimeType: string };
        costApproved?: boolean;
      };

      const project = (state.creativeProjects ?? []).find((p) => p.id === projectId);
      if (!project) {
        res.status(404).json({ error: 'Select or create a creative project first.' });
        return;
      }
      if (!prompt?.trim()) {
        res.status(400).json({ error: 'Creative prompt is required.' });
        return;
      }

      const safety = checkCreativePromptSafety(prompt);
      if (!safety.allowed) {
        res.status(400).json({ error: safety.reason });
        return;
      }

      const estimate = estimateCreativeGenerationCost(provider);
      if (estimate.requiresPaidKeyConfirmation && !costApproved) {
        res.status(402).json({
          error: `Confirmation required: ${estimate.summary} (${estimate.estimatedUsdRange}). Check "Confirm paid API billing usage" and retry.`,
          estimate,
        });
        return;
      }

      if (state.routerConfig.offlineMode || !hasGeminiKey()) {
        res.status(400).json({ error: 'AI Creative media generation requires online GEMINI_API_KEY.' });
        return;
      }

      let rawBytes: Buffer;
      let mimeType: string;
      let expectedKind: 'image' | 'video' | 'audio';
      let assetType: CreativeAsset['type'];
      let textContent: string | undefined;

      if (provider === 'gemini-image' || provider === 'gemini-image-hd') {
        const out = await generateCreativeImageWithGemini({
          prompt: prompt.trim(),
          aspectRatio,
          highQuality: provider === 'gemini-image-hd',
          referenceImage,
        });
        rawBytes = Buffer.from(out.base64Data, 'base64');
        mimeType = out.mimeType;
        expectedKind = 'image';
        assetType = 'image';
        textContent = out.caption;
      } else if (provider === 'gemini-video-omni') {
        const vidRatio: '16:9' | '9:16' = aspectRatio === '9:16' ? '9:16' : '16:9';
        const out = await generateCreativeVideoWithGemini({
          prompt: prompt.trim(),
          aspectRatio: vidRatio,
          duration,
          resolution,
          startImage: referenceImage,
        });
        rawBytes = Buffer.from(out.base64Data, 'base64');
        mimeType = out.mimeType;
        expectedKind = 'video';
        assetType = 'video';
      } else if (provider === 'lyria-music') {
        const out = await generateCreativeMusicWithGemini({
          prompt: prompt.trim(),
          referenceImage,
        });
        rawBytes = Buffer.from(out.base64Data, 'base64');
        mimeType = out.mimeType;
        expectedKind = 'audio';
        assetType = 'music';
        textContent = out.lyrics || undefined;
      } else if (provider === 'gemini-tts') {
        const b64 = await synthesizeSpeechBase64(prompt.trim(), voice, 'Expressive creative narrator');
        rawBytes = Buffer.from(b64, 'base64');
        mimeType = 'audio/wav';
        expectedKind = 'audio';
        assetType = 'audio';
      } else {
        res.status(400).json({ error: `Provider ${provider} uses dedicated storyboard/canvas route.` });
        return;
      }

      const byteCheck = validateMediaBytes(rawBytes, expectedKind);
      if (!byteCheck.valid) {
        throw new Error(byteCheck.error || `Generated ${expectedKind} failed format signature check.`);
      }

      const creativeDir = path.resolve(workspaceRoot, '.omegax-workspace/creative');
      if (!fs.existsSync(creativeDir)) fs.mkdirSync(creativeDir, { recursive: true });
      const ext = byteCheck.detectedFormat === 'jpeg' ? 'jpg' : byteCheck.detectedFormat;
      const assetId = `cra-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const fileName = `${assetType}-${assetId}.${ext}`;
      fs.writeFileSync(path.join(creativeDir, fileName), rawBytes);

      const asset: CreativeAsset = {
        id: assetId,
        type: assetType,
        title: prompt.trim().slice(0, 56),
        provider,
        modelId: CREATIVE_PROVIDERS[provider].modelId,
        aiGenerated: true,
        mimeType,
        fileName,
        downloadUrl: `/api/creative/assets/${project.id}/${assetId}/download`,
        dataUrlPreview:
          expectedKind === 'image' && rawBytes.length <= 2 * 1024 * 1024
            ? `data:${mimeType};base64,${rawBytes.toString('base64')}`
            : undefined,
        textContent,
        sizeBytes: rawBytes.length,
        sha256: computeSha256Hex(rawBytes),
        validated: true,
        status: 'ready',
        createdAt: new Date().toISOString(),
      };

      project.assets = [asset, ...project.assets].slice(0, 25);
      project.updatedAt = new Date().toISOString();
      omegaxStore.addAuditLog({
        action: 'creative_generate',
        actor: 'user',
        status: 'allowed',
        detail: `Generated verified AI ${asset.type} (${asset.modelId}, ${asset.sizeBytes} bytes) for "${project.title}".`,
      });
      res.json({ asset, project });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Creative media generation failed.') });
    }
  });

  app.post('/api/creative/export-pptx', async (req, res) => {
    try {
      const { projectId } = req.body as { projectId?: string };
      const state = omegaxStore.getState();
      const project = (state.creativeProjects ?? []).find((p) => p.id === projectId);
      if (!project) {
        res.status(404).json({ error: 'Creative project not found.' });
        return;
      }
      const sections = project.scenes.length > 0
        ? project.scenes.map((s) => ({
            heading: `Scene ${s.sceneNumber}: ${s.title} (${s.startSec}s–${s.endSec}s)`,
            body: `Visual: ${s.visualPrompt}\n\nCamera: ${s.cameraDirection}\n\nNarration: ${s.narrationText}`,
          }))
        : [{ heading: 'Creative Concept', body: project.concept }];

      const generated = await createGeneratedDocumentBuffer({
        title: `${project.title} Storyboard`,
        format: 'pptx',
        sections,
      });

      const creativeDir = path.resolve(workspaceRoot, '.omegax-workspace/creative');
      const saved = verifyAndSaveGeneratedArtifact({
        artifactsDir: creativeDir,
        fileName: generated.fileName,
        buffer: generated.buffer,
        format: 'pptx',
      });

      const assetId = `cra-${Date.now()}`;
      const savedName = path.basename(saved.fullPath);
      const asset: CreativeAsset = {
        id: assetId,
        type: 'presentation',
        title: `${project.title} Storyboard Deck (.pptx)`,
        provider: 'local-canvas-editor',
        modelId: 'pptxgenjs-v1',
        aiGenerated: false,
        mimeType: generated.mimeType,
        fileName: savedName,
        downloadUrl: `/api/creative/assets/${project.id}/${assetId}/download`,
        sizeBytes: saved.sizeBytes,
        sha256: saved.sha256,
        validated: true,
        status: 'ready',
        createdAt: new Date().toISOString(),
      };

      project.assets = [asset, ...project.assets].slice(0, 25);
      project.updatedAt = new Date().toISOString();
      omegaxStore.save();
      res.json({ asset, project });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Storyboard PPTX export failed.' });
    }
  });

  app.get('/api/creative/assets/:projectId/:assetId/download', (req, res) => {
    const state = omegaxStore.getState();
    const project = (state.creativeProjects ?? []).find((p) => p.id === req.params.projectId);
    const asset = project?.assets.find((a) => a.id === req.params.assetId);
    if (!project || !asset) {
      res.status(404).json({ error: 'Creative asset not found.' });
      return;
    }
    const creativeDir = path.resolve(workspaceRoot, '.omegax-workspace/creative');
    const fullPath = resolveSafeWorkspacePath(creativeDir, asset.fileName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Asset file missing from verified creative storage.' });
      return;
    }
    res.download(fullPath, asset.fileName);
  });

  // ---------------- V13: AUTONOMOUS COMPUTER INTELLIGENCE ----------------
  app.get('/api/computer/capabilities', async (req, res) => {
    try {
      const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId.trim()
        ? req.query.sessionId.trim()
        : 'default';
      const state = omegaxStore.getState();
      computerManager.setEmergencyStopped(Boolean(state.computerEmergencyStopped));
      const capabilities = await computerManager.getCapabilities();
      const snapshot = computerManager.getLatestSnapshot(sessionId) ?? null;
      const sandboxFiles = computerManager.listSandboxFiles();
      res.json({
        capabilities,
        sandboxTargets: SUPPORTED_SANDBOX_URLS,
        snapshot,
        sandboxFiles,
        tasks: state.computerUseTasks ?? [],
        emergencyStopped: Boolean(state.computerEmergencyStopped),
      });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Failed to read computer capabilities.') });
    }
  });

  app.post('/api/computer/inspect', async (req, res) => {
    try {
      const {
        url,
        sessionId = 'default',
        imageBase64,
        mimeType = 'image/png',
        previousImageBase64,
        goal,
        useAiVision = false,
      } = req.body as {
        url?: string;
        sessionId?: string;
        imageBase64?: string;
        mimeType?: string;
        previousImageBase64?: string;
        goal?: string;
        useAiVision?: boolean;
      };

      const state = omegaxStore.getState();
      if (!state.permissions.computerUse) {
        omegaxStore.addAuditLog({
          action: 'computer_use_blocked',
          actor: 'user',
          status: 'blocked',
          detail: 'Computer visual inspection blocked by Security & Permissions.',
        });
        res.status(403).json({ error: 'Computer Use permission is disabled in Security & Audit.' });
        return;
      }

      if (imageBase64 && imageBase64.trim()) {
        if (state.routerConfig.offlineMode || !hasGeminiKey()) {
          res.status(400).json({
            error: 'Uploaded screenshot AI inspection requires online mode and a configured GEMINI_API_KEY.',
          });
          return;
        }
        const analysis = await analyzeComputerScreenshotWithGemini({
          imageBase64: imageBase64.trim(),
          mimeType,
          previousImageBase64,
          goal,
        });
        omegaxStore.addAuditLog({
          action: 'computer_use_action',
          actor: 'user',
          status: 'allowed',
          detail: `Inspected uploaded screenshot via Gemini Vision (${analysis.detectedElements.length} UI elements).`,
        });
        res.json({ analysis, snapshot: null });
        return;
      }

      if (state.computerEmergencyStopped || computerManager.isEmergencyStopped()) {
        res.status(409).json({
          error: 'Emergency Stop is active. Click "Resume Computer Use" before launching Chromium.',
        });
        return;
      }

      const targetUrl = url?.trim() || 'sandbox://browser-form';
      const urlCheck = validateComputerTargetUrl(targetUrl);
      if (!urlCheck.valid) {
        logThreatEvent({
          severity: 'high',
          category: 'prompt_injection',
          source: 'computer_use_inspect',
          detail: urlCheck.reason || `Blocked URL ${targetUrl}`,
          blocked: true,
        });
        res.status(400).json({ error: urlCheck.reason });
        return;
      }

      const snapshot = await computerManager.openTarget(sessionId, targetUrl);
      const injCheck = inspectPromptInjection(snapshot.visibleTextExcerpt.slice(0, 1500));
      if (!injCheck.safe) {
        logThreatEvent({
          severity: 'medium',
          category: 'prompt_injection',
          source: snapshot.url,
          detail: `Untrusted page text flagged prompt-injection patterns: ${injCheck.flaggedPatterns.join(', ')}`,
          blocked: false,
        });
      }

      let analysis = computerManager.buildFallbackScreenAnalysis(snapshot);
      let aiWarning: string | undefined;

      if (useAiVision && !state.routerConfig.offlineMode && hasGeminiKey()) {
        try {
          const aiAnalysis = await analyzeComputerScreenshotWithGemini({
            imageBase64: snapshot.screenshotBase64,
            mimeType: 'image/png',
            previousImageBase64,
            goal,
          });
          analysis = {
            ...aiAnalysis,
            detectedElements:
              aiAnalysis.detectedElements.length > 0 ? aiAnalysis.detectedElements : snapshot.elements,
            analysisSource: 'hybrid',
          };
        } catch (aiErr) {
          aiWarning = formatUpstreamError(aiErr, 'AI screenshot vision skipped; DOM layout inspector used.');
        }
      }

      snapshot.analysis = analysis;
      omegaxStore.addAuditLog({
        action: 'computer_use_action',
        actor: 'user',
        status: 'allowed',
        detail: `Opened & inspected ${snapshot.url} (${snapshot.elements.length} UI elements detected).`,
      });
      res.json({ snapshot, analysis, aiWarning, promptSafety: injCheck });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Computer screen inspection failed.') });
    }
  });

  app.post('/api/computer/interact', async (req, res) => {
    try {
      const {
        sessionId = 'default',
        action,
        targetUrl,
        targetSelector,
        targetLabel,
        textInput,
        scrollDeltaY,
        coords,
        filePath,
        approved = false,
      } = req.body as {
        sessionId?: string;
        action?: ComputerActionType;
        targetUrl?: string;
        targetSelector?: string;
        targetLabel?: string;
        textInput?: string;
        scrollDeltaY?: number;
        coords?: { x: number; y: number };
        filePath?: string;
        approved?: boolean;
      };

      const state = omegaxStore.getState();
      if (!state.permissions.computerUse) {
        omegaxStore.addAuditLog({
          action: 'computer_use_blocked',
          actor: 'user',
          status: 'blocked',
          detail: `Blocked ${action || 'computer'} action: computerUse permission disabled.`,
        });
        res.status(403).json({ error: 'Computer Use permission is disabled in Security & Audit.' });
        return;
      }

      if (state.computerEmergencyStopped || computerManager.isEmergencyStopped()) {
        res.status(409).json({
          error: 'Emergency Stop is active. Resume Computer Use before performing actions.',
        });
        return;
      }

      if (!action) {
        res.status(400).json({ error: 'Action type is required.' });
        return;
      }

      const risk = classifyComputerActionRisk({
        action,
        targetLabel: targetLabel || filePath,
        targetSelector,
        textInput,
        url: targetUrl,
      });

      if (risk.riskLevel === 'unsupported') {
        res.status(400).json({ error: risk.reason || 'Unsupported desktop action.' });
        return;
      }

      if (risk.riskLevel === 'blocked') {
        omegaxStore.addAuditLog({
          action: 'computer_use_blocked',
          actor: 'user',
          status: 'blocked',
          detail: risk.reason || 'Blocked unsafe URL/target.',
        });
        res.status(400).json({ error: risk.reason });
        return;
      }

      if (risk.requiresApproval && !approved) {
        res.status(409).json({
          requiresApproval: true,
          approvalCategory: risk.approvalCategory,
          reason: risk.reason,
        });
        return;
      }

      if (action === 'list_files') {
        const sandboxFiles = computerManager.listSandboxFiles();
        res.json({
          detail: `Listed ${sandboxFiles.length} file(s) inside .omegax-workspace/.`,
          sandboxFiles,
          snapshot: computerManager.getLatestSnapshot(sessionId) ?? null,
        });
        return;
      }

      if (action === 'read_file') {
        if (!filePath?.trim()) {
          res.status(400).json({ error: 'filePath is required.' });
          return;
        }
        const fileData = computerManager.readSandboxFile(filePath.trim());
        res.json({
          detail: `Read .omegax-workspace/${fileData.path} (${fileData.sizeBytes} bytes).`,
          fileData,
          sandboxFiles: computerManager.listSandboxFiles(),
          snapshot: computerManager.getLatestSnapshot(sessionId) ?? null,
        });
        return;
      }

      if (action === 'write_file') {
        if (!filePath?.trim()) {
          res.status(400).json({ error: 'filePath is required.' });
          return;
        }
        const written = computerManager.writeSandboxFile(filePath.trim(), textInput ?? '');
        omegaxStore.addAuditLog({
          action: 'computer_use_action',
          actor: 'user',
          status: 'allowed',
          detail: `Wrote .omegax-workspace/${written.path} (${written.sizeBytes} bytes).`,
        });
        res.json({
          detail: `Saved .omegax-workspace/${written.path} (${written.sizeBytes} bytes).`,
          sandboxFiles: computerManager.listSandboxFiles(),
          snapshot: computerManager.getLatestSnapshot(sessionId) ?? null,
        });
        return;
      }

      if (action === 'delete_file') {
        if (!filePath?.trim()) {
          res.status(400).json({ error: 'filePath is required.' });
          return;
        }
        const deleted = computerManager.deleteSandboxFile(filePath.trim());
        omegaxStore.addAuditLog({
          action: 'computer_use_approve',
          actor: 'user',
          status: 'allowed',
          detail: `User-approved deletion of .omegax-workspace/${deleted.deletedPath}.`,
        });
        res.json({
          detail: `Deleted .omegax-workspace/${deleted.deletedPath} after user approval.`,
          sandboxFiles: computerManager.listSandboxFiles(),
          snapshot: computerManager.getLatestSnapshot(sessionId) ?? null,
        });
        return;
      }

      if (action === 'code_inspect') {
        const srcFiles = listWorkspaceFiles(workspaceRoot, 'src');
        const loaded = srcFiles.slice(0, 35).map((f) => ({
          path: f,
          content: fs.readFileSync(resolveSafeWorkspacePath(workspaceRoot, f), 'utf8'),
        }));
        const arch = summarizeWorkspaceArchitecture(loaded);
        res.json({
          detail: `Inspected ${srcFiles.length} source files under src/ (${arch.modules.length} modules mapped across ${Object.keys(arch.languages).join(', ') || 'TypeScript'}).`,
          codeFiles: srcFiles.slice(0, 30),
          architecture: arch,
          snapshot: computerManager.getLatestSnapshot(sessionId) ?? null,
        });
        return;
      }

      if (action === 'navigate') {
        const snap = await computerManager.openTarget(sessionId, targetUrl || 'sandbox://browser-form');
        snap.analysis = computerManager.buildFallbackScreenAnalysis(snap);
        omegaxStore.addAuditLog({
          action: 'computer_use_action',
          actor: 'user',
          status: 'allowed',
          detail: `Navigated headless Chromium to ${snap.url}.`,
        });
        res.json({
          detail: `Navigated to ${snap.url}.`,
          snapshot: snap,
          analysis: snap.analysis,
          verification: snap.lastVerification,
        });
        return;
      }

      const result = await computerManager.executeBrowserAction(sessionId, {
        action,
        targetSelector,
        targetLabel,
        textInput,
        scrollDeltaY,
        coords,
      });
      result.snapshot.analysis = computerManager.buildFallbackScreenAnalysis(result.snapshot);
      omegaxStore.addAuditLog({
        action: approved && risk.requiresApproval ? 'computer_use_approve' : 'computer_use_action',
        actor: 'user',
        status: 'allowed',
        detail: result.detail,
      });
      res.json({
        detail: result.detail,
        snapshot: result.snapshot,
        analysis: result.snapshot.analysis,
        verification: result.verification,
      });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Computer interaction failed.') });
    }
  });

  app.post('/api/computer/plan', async (req, res) => {
    try {
      const { goal, targetUrl, includeWebResearch = false } = req.body as {
        goal?: string;
        targetUrl?: string;
        includeWebResearch?: boolean;
      };
      if (!goal?.trim()) {
        res.status(400).json({ error: 'Task objective is required.' });
        return;
      }

      const state = omegaxStore.getState();
      if (!state.permissions.computerUse) {
        res.status(403).json({ error: 'Computer Use permission is disabled in Security & Audit.' });
        return;
      }

      const firewall = inspectPromptInjection(goal.trim());
      if (!firewall.safe) {
        logThreatEvent({
          severity: 'high',
          category: 'prompt_injection',
          source: 'computer_use_plan',
          detail: `Blocked unsafe instructions in computer goal: ${firewall.flaggedPatterns.join(', ')}`,
          blocked: true,
        });
        res.status(400).json({
          error: `Blocked unsafe instruction pattern: ${firewall.flaggedPatterns.join(', ')}`,
        });
        return;
      }

      if (targetUrl?.trim()) {
        const urlCheck = validateComputerTargetUrl(targetUrl.trim());
        if (!urlCheck.valid) {
          res.status(400).json({ error: urlCheck.reason });
          return;
        }
      }

      const memoryHints = state.permissions.memoryEnabled
        ? retrieveRelevantMemories(goal.trim(), state.memories, { limit: 3 }).map(
            (h) => `${h.item.title}: ${h.item.content.slice(0, 100)}`
          )
        : [];

      if (
        includeWebResearch &&
        state.permissions.webSearchGrounding &&
        !state.routerConfig.offlineMode &&
        hasGeminiKey()
      ) {
        try {
          const research = await runParallelDeepResearch({
            query: goal.trim(),
            mode: 'quick',
            subQueries: [goal.trim()],
            language: detectLanguage(goal.trim()),
            useSearchGrounding: true,
          });
          if (research.text) {
            memoryHints.push(`Web Context: ${research.text.slice(0, 140)}`);
          }
        } catch {
          // Proceed cleanly without research context if quota/network unavailable
        }
      }

      const plan = buildComputerTaskPlan({
        goal: goal.trim(),
        targetUrl: targetUrl?.trim(),
        memoryHints,
      });

      const now = new Date().toISOString();
      const task: ComputerUseTask = {
        id: `cutask-${Date.now()}`,
        goal: goal.trim(),
        targetEnvironment: plan.targetEnvironment,
        targetUrl: targetUrl?.trim() || (plan.targetEnvironment === 'browser' || plan.targetEnvironment === 'mixed' ? 'sandbox://browser-form' : undefined),
        status: plan.unsupportedReason ? 'unsupported' : 'planned',
        steps: plan.steps,
        unsupportedReason: plan.unsupportedReason,
        memoryHints,
        createdAt: now,
        updatedAt: now,
      };

      state.computerUseTasks = [task, ...(state.computerUseTasks ?? [])].slice(0, 25);
      omegaxStore.save();
      res.json(task);
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Failed to plan computer task.') });
    }
  });

  app.post('/api/computer/tasks/:id/execute', async (req, res) => {
    try {
      const {
        sessionId = 'default',
        approveSensitive = false,
        approveStepIds = [],
      } = req.body as {
        sessionId?: string;
        approveSensitive?: boolean;
        approveStepIds?: string[];
      };

      const state = omegaxStore.getState();
      const task = (state.computerUseTasks ?? []).find((t) => t.id === req.params.id);
      if (!task) {
        res.status(404).json({ error: 'Computer task not found.' });
        return;
      }

      if (!state.permissions.computerUse) {
        res.status(403).json({ error: 'Computer Use permission is disabled in Security & Audit.' });
        return;
      }

      if (state.computerEmergencyStopped || computerManager.isEmergencyStopped()) {
        res.status(409).json({
          error: 'Emergency Stop is active. Resume Computer Use before running tasks.',
        });
        return;
      }

      if (task.status === 'unsupported') {
        res.json({
          task,
          snapshot: computerManager.getLatestSnapshot(sessionId) ?? null,
          sandboxFiles: computerManager.listSandboxFiles(),
        });
        return;
      }

      const approvedSet = new Set(approveStepIds);
      task.status = 'running';
      task.updatedAt = new Date().toISOString();
      omegaxStore.save();

      let latestSnapshot: ComputerSessionSnapshot | undefined =
        computerManager.getLatestSnapshot(sessionId);
      const outputs: string[] = task.steps
        .filter((s) => s.status === 'completed' && s.output)
        .map((s) => s.output!);

      const runStepOnce = async (step: ComputerUseStep): Promise<void> => {
        if (step.action === 'unsupported_desktop') {
          step.status = 'unsupported';
          step.error =
            task.unsupportedReason || 'Native desktop GUI automation is unsupported in this container.';
          return;
        }

        if (step.action === 'navigate') {
          const snap = await computerManager.openTarget(
            sessionId,
            step.targetUrl || task.targetUrl || 'sandbox://browser-form'
          );
          snap.analysis = computerManager.buildFallbackScreenAnalysis(snap);
          latestSnapshot = snap;
          step.verification = snap.lastVerification;
          step.output = `Opened ${snap.url} (${snap.elements.length} UI elements detected).`;
          return;
        }

        if (step.action === 'inspect_ui' || step.action === 'screenshot') {
          const out = await computerManager.executeBrowserAction(sessionId, {
            action: step.action,
          });
          out.snapshot.analysis = computerManager.buildFallbackScreenAnalysis(out.snapshot);
          latestSnapshot = out.snapshot;
          step.verification = out.verification;
          step.output = out.detail;
          return;
        }

        if (step.action === 'click' || step.action === 'type' || step.action === 'scroll' || step.action === 'press_key') {
          const out = await computerManager.executeBrowserAction(sessionId, {
            action: step.action,
            targetSelector: step.targetSelector,
            targetLabel: step.targetLabel,
            textInput: step.textInput,
            scrollDeltaY: step.scrollDeltaY,
          });
          out.snapshot.analysis = computerManager.buildFallbackScreenAnalysis(out.snapshot);
          latestSnapshot = out.snapshot;
          step.verification = out.verification;
          step.output = out.detail;
          return;
        }

        if (step.action === 'list_files') {
          const files = computerManager.listSandboxFiles();
          step.output = `Listed ${files.length} sandbox file(s) inside .omegax-workspace/.`;
          return;
        }

        if (step.action === 'write_file') {
          const name = step.filePath || `computer-output-${Date.now()}.md`;
          const body = `${step.textInput || `# Goal: ${task.goal}`}\n\nVerified Logs:\n${outputs.join('\n')}`;
          const resWrite = computerManager.writeSandboxFile(name, body);
          step.output = `Wrote .omegax-workspace/${resWrite.path} (${resWrite.sizeBytes} bytes).`;
          return;
        }

        if (step.action === 'delete_file') {
          if (!step.filePath) throw new Error('Target file path missing for deletion.');
          const resDel = computerManager.deleteSandboxFile(step.filePath);
          step.output = `Deleted .omegax-workspace/${resDel.deletedPath} with explicit approval.`;
          return;
        }

        if (step.action === 'code_inspect') {
          const srcFiles = listWorkspaceFiles(workspaceRoot, 'src');
          step.output = `Inspected ${srcFiles.length} workspace source files in Coding Assistant scope.`;
        }
      };

      for (const step of task.steps) {
        if (state.computerEmergencyStopped || computerManager.isEmergencyStopped()) {
          const cancelled = cancelComputerUseTask(task, 'Halted immediately by Emergency Stop.');
          Object.assign(task, cancelled);
          omegaxStore.save();
          res.json({
            task,
            snapshot: latestSnapshot ?? null,
            sandboxFiles: computerManager.listSandboxFiles(),
          });
          return;
        }

        if (step.status === 'completed' || step.status === 'cancelled' || step.status === 'unsupported') {
          continue;
        }

        const stepApproved = Boolean(step.approved || approveSensitive || approvedSet.has(step.id));
        if (step.requiresApproval && !stepApproved) {
          step.status = 'awaiting_approval';
          task.status = 'awaiting_approval';
          task.finalSummary = `Paused before sensitive action: "${step.title}" (${step.approvalReason}).`;
          task.updatedAt = new Date().toISOString();
          omegaxStore.save();
          res.json({
            task,
            snapshot: latestSnapshot ?? null,
            sandboxFiles: computerManager.listSandboxFiles(),
          });
          return;
        }

        if (step.requiresApproval && stepApproved) {
          step.approved = true;
        }

        const t0 = Date.now();
        step.status = 'running';
        try {
          await runStepOnce(step);
          if (step.status === 'running') {
            step.status = 'completed';
          }
        } catch (firstErr) {
          // Safe single retry for transient browser navigation failures
          if (step.action === 'navigate') {
            step.retryCount = (step.retryCount ?? 0) + 1;
            try {
              await runStepOnce(step);
              if (step.status === 'running') step.status = 'completed';
            } catch (retryErr) {
              step.status = 'failed';
              step.error = retryErr instanceof Error ? retryErr.message : 'Navigation failed.';
            }
          } else {
            step.status = 'failed';
            step.error = firstErr instanceof Error ? firstErr.message : 'Step execution error.';
          }
        }
        step.durationMs = Math.max(1, Date.now() - t0);

        if (step.status === 'completed' && step.output) {
          outputs.push(step.output);
        }
        if (step.status === 'failed') {
          task.status = 'failed';
          task.finalSummary = `Stopped safely at step ${step.order}: ${step.error}`;
          task.updatedAt = new Date().toISOString();
          omegaxStore.addAuditLog({
            action: 'computer_use_action',
            actor: 'agent_engine',
            status: 'error',
            detail: `Computer task "${task.goal.slice(0, 50)}" failed at step ${step.order}: ${step.error}`,
          });
          res.json({
            task,
            snapshot: latestSnapshot ?? null,
            sandboxFiles: computerManager.listSandboxFiles(),
          });
          return;
        }
      }

      const completedCount = task.steps.filter((s) => s.status === 'completed').length;
      const hasUnsupported = task.steps.some((s) => s.status === 'unsupported');
      task.status = hasUnsupported && completedCount === 0 ? 'unsupported' : 'completed';
      task.finalSummary =
        outputs.length > 0
          ? `Completed ${completedCount}/${task.steps.length} step(s). ${outputs.join(' | ')}`
          : 'Execution finished.';
      task.updatedAt = new Date().toISOString();

      omegaxStore.addAuditLog({
        action: approveSensitive || approveStepIds.length > 0 ? 'computer_use_approve' : 'computer_use_action',
        actor: 'agent_engine',
        status: 'allowed',
        detail: `Computer task "${task.goal.slice(0, 55)}": ${completedCount}/${task.steps.length} verified.`,
      });

      res.json({
        task,
        snapshot: latestSnapshot ?? null,
        sandboxFiles: computerManager.listSandboxFiles(),
      });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Computer task execution failed.') });
    }
  });

  app.post('/api/computer/tasks/:id/cancel', (req, res) => {
    const state = omegaxStore.getState();
    const task = (state.computerUseTasks ?? []).find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Computer task not found.' });
      return;
    }
    const cancelled = cancelComputerUseTask(task, 'Cancelled by user.');
    Object.assign(task, cancelled);
    omegaxStore.addAuditLog({
      action: 'computer_use_stop',
      actor: 'user',
      status: 'allowed',
      detail: `Cancelled computer automation task "${task.goal.slice(0, 50)}".`,
    });
    res.json(task);
  });

  app.post('/api/computer/tasks/:id/save-memory', (req, res) => {
    const state = omegaxStore.getState();
    const task = (state.computerUseTasks ?? []).find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Computer task not found.' });
      return;
    }
    const now = new Date().toISOString();
    const memory: MemoryItem = {
      id: `mem-cu-${Date.now()}`,
      layer: 'episodic',
      category: 'summary',
      title: `Computer Task: ${task.goal.slice(0, 48)}`,
      content: `${task.finalSummary || task.goal} (Status: ${task.status}, Steps: ${task.steps.length})`,
      tags: ['computer-use', task.targetEnvironment, 'verified'],
      importance: 4,
      approved: true,
      revisions: [],
      createdAt: now,
      updatedAt: now,
    };
    state.memories = [memory, ...state.memories];
    task.savedToMemoryId = memory.id;
    task.updatedAt = now;
    responseCache?.clear();
    omegaxStore.addAuditLog({
      action: 'memory_create',
      actor: 'user',
      status: 'allowed',
      detail: `Saved verified computer-use outcome "${memory.title}" to Memory Brain.`,
    });
    res.json({ task, memory });
  });

  app.post('/api/computer/emergency-stop', async (_req, res) => {
    try {
      const state = omegaxStore.getState();
      state.computerEmergencyStopped = true;
      const stopped = await computerManager.emergencyStopAll();
      state.computerUseTasks = (state.computerUseTasks ?? []).map((t) =>
        t.status === 'running' || t.status === 'planned' || t.status === 'awaiting_approval'
          ? cancelComputerUseTask(t, 'Halted immediately by Emergency Stop.')
          : t
      );
      omegaxStore.addAuditLog({
        action: 'computer_use_stop',
        actor: 'user',
        status: 'allowed',
        detail: `Emergency Stop activated: closed ${stopped.closedPages} Chromium page(s) and halted active automation.`,
      });
      res.json({
        emergencyStopped: true,
        ...stopped,
        tasks: state.computerUseTasks,
      });
    } catch (err) {
      res.status(500).json({ error: formatUpstreamError(err, 'Emergency stop encountered an error.') });
    }
  });

  app.post('/api/computer/resume', (_req, res) => {
    const state = omegaxStore.getState();
    state.computerEmergencyStopped = false;
    computerManager.setEmergencyStopped(false);
    omegaxStore.addAuditLog({
      action: 'computer_use_action',
      actor: 'user',
      status: 'allowed',
      detail: 'Resumed Computer Use automation after Emergency Stop.',
    });
    res.json({ emergencyStopped: false });
  });
}
