import { evaluateSafeArithmetic, extractArithmeticExpressions } from './selfCheck';
import { retrieveRelevantMemories } from './memoryEngine';
import {
  LanguageAnalysis,
  MemoryItem,
  ModelId,
  ProviderHealth,
  RouterConfig,
  RoutingDecision,
  ToolRequirement,
} from './types';

export interface ProviderOutput {
  text: string;
  inputTokens: number;
  outputTokens: number;
  sources?: Array<{ title: string; url: string }>;
}

export type ProviderInvoker = (
  model: ModelId,
  signal: AbortSignal
) => Promise<ProviderOutput>;

export interface CacheEntry {
  key: string;
  modelUsed: ModelId;
  output: ProviderOutput;
  expiresAt: number;
}

const MODEL_PRICING_PER_1M: Record<ModelId, { input: number; output: number }> = {
  'gemini-4-hydrogen': { input: 0.15, output: 0.6 },
  'gemini-3.1-flash-lite': { input: 0.05, output: 0.2 },
  'local-deterministic': { input: 0, output: 0 },
};

export function estimateCostUsd(model: ModelId, inputTokens: number, outputTokens: number): number {
  const rates = MODEL_PRICING_PER_1M[model];
  const cost = (inputTokens / 1_000_000) * rates.input + (outputTokens / 1_000_000) * rates.output;
  return Number(cost.toFixed(6));
}

export function createInitialProviderHealth(): Record<ModelId, ProviderHealth> {
  const now = new Date().toISOString();
  return {
    'gemini-4-hydrogen': {
      modelId: 'gemini-4-hydrogen',
      label: 'Gemini 4 Hydrogen',
      role: 'Primary Reasoning, Coding, Grounding & Multimodal',
      status: 'healthy',
      requests: 0,
      failures: 0,
      avgLatencyMs: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      estimatedCostUsd: 0,
      lastCheckedAt: now,
    },
    'gemini-3.1-flash-lite': {
      modelId: 'gemini-3.1-flash-lite',
      label: 'Gemini 3.1 Flash Lite',
      role: 'Low-Latency Classification & Quick Dialogue',
      status: 'healthy',
      requests: 0,
      failures: 0,
      avgLatencyMs: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      estimatedCostUsd: 0,
      lastCheckedAt: now,
    },
    'local-deterministic': {
      modelId: 'local-deterministic',
      label: 'Local Deterministic Engine',
      role: 'Offline Math, Memory Recall & Resilience Fallback',
      status: 'healthy',
      requests: 0,
      failures: 0,
      avgLatencyMs: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      estimatedCostUsd: 0,
      lastCheckedAt: now,
    },
  };
}

export class ResponseCache {
  private store = new Map<string, CacheEntry>();
  private ttlMs: number;

  constructor(ttlMs = 5 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  buildKey(query: string, model: ModelId, memoryDigest: string): string {
    return `${model}::${memoryDigest}::${query.trim().toLowerCase()}`;
  }

  get(key: string): CacheEntry | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  set(key: string, modelUsed: ModelId, output: ProviderOutput): void {
    if (this.store.size > 100) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    this.store.set(key, {
      key,
      modelUsed,
      output,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  clear(): void {
    this.store.clear();
  }
}

export function runLocalDeterministicEngine(params: {
  query: string;
  language: LanguageAnalysis;
  memories: MemoryItem[];
  reasonForFallback?: string;
}): ProviderOutput {
  const { query, language, memories, reasonForFallback } = params;
  const exprs = extractArithmeticExpressions(query);
  const directEval = evaluateSafeArithmetic(query);
  const recalled = retrieveRelevantMemories(query, memories, { limit: 3 });

  const parts: string[] = [];

  if (reasonForFallback) {
    parts.push(
      language.language === 'hindi'
        ? `नोट: क्लाउड AI प्रदाता उपलब्ध नहीं था (${reasonForFallback}), इसलिए OMEGAX ने स्थानीय (Local) इंजन से सत्यापित उत्तर तैयार किया है।`
        : language.language === 'hinglish'
          ? `Note: Cloud AI provider abhi available nahi tha (${reasonForFallback}), isliye OMEGAX ne Local Deterministic Engine se verified response diya hai.`
          : `Notice: Cloud AI provider was unavailable (${reasonForFallback}), so OMEGAX handled this via its Local Deterministic Engine.`
    );
  }

  if (directEval !== null) {
    parts.push(`Computed Result: **${directEval}**`);
  } else if (exprs.length > 0) {
    const lines = exprs.map((e) => `- \`${e.expression}\` = **${e.expected}**`);
    parts.push(`Verified Local Calculations:\n${lines.join('\n')}`);
  }

  if (recalled.length > 0) {
    const memLines = recalled.map(
      (r) => `- **${r.item.title}** (${r.item.category}): ${r.item.content}`
    );
    parts.push(`Relevant Stored Memory:\n${memLines.join('\n')}`);
  }

  if (directEval === null && exprs.length === 0 && recalled.length === 0) {
    if (language.language === 'hindi') {
      parts.push(
        'मैं इस प्रश्न का उत्तर बिना किसी अनुमान के देना चाहता हूँ। अभी स्थानीय ऑफ़लाइन इंजन केवल सटीक गणित और सहेजी गई मेमोरी खोज सकता है। पूर्ण तर्क और वेब शोध के लिए कृपया क्लाउड मॉडल कनेक्शन सक्रिय करें।'
      );
    } else if (language.language === 'hinglish') {
      parts.push(
        'Main bina guess kiye accurate jawab dena chahta hoon. Abhi Local Offline Engine sirf exact math aur saved memory search handle kar sakta hai. Deep reasoning ke liye cloud Gemini connection active hona zaroori hai.'
      );
    } else {
      parts.push(
        'To avoid fabricating an answer, the Local Deterministic Engine only executes verified calculations and stored memory retrieval. Reconnect a live Gemini provider for open-ended reasoning or web-grounded research.'
      );
    }
  }

  const text = parts.join('\n\n');
  return {
    text,
    inputTokens: Math.ceil(query.length / 4),
    outputTokens: Math.ceil(text.length / 4),
  };
}

export async function executeWithResilience(params: {
  routing: RoutingDecision;
  routerConfig: RouterConfig;
  query: string;
  memoryDigest: string;
  cache?: ResponseCache;
  healthMap: Record<ModelId, ProviderHealth>;
  invoker: ProviderInvoker;
  externalSignal?: AbortSignal;
}): Promise<{
  modelUsed: ModelId;
  output: ProviderOutput;
  latencyMs: number;
  cached: boolean;
  fallbackUsed: boolean;
  attempts: Array<{ model: ModelId; ok: boolean; error?: string; latencyMs: number }>;
}> {
  const { routing, routerConfig, query, memoryDigest, cache, healthMap, invoker, externalSignal } = params;
  const modelsToTry: ModelId[] = [routing.selectedModel, ...routing.fallbackChain];
  const attempts: Array<{ model: ModelId; ok: boolean; error?: string; latencyMs: number }> = [];

  if (externalSignal?.aborted) {
    throw new Error('Request cancelled by user.');
  }

  if (routerConfig.enableCache && cache && !routing.useSearchGrounding) {
    const cacheKey = cache.buildKey(query, routing.selectedModel, memoryDigest);
    const cachedHit = cache.get(cacheKey);
    if (cachedHit) {
      return {
        modelUsed: cachedHit.modelUsed,
        output: cachedHit.output,
        latencyMs: 1,
        cached: true,
        fallbackUsed: false,
        attempts: [{ model: cachedHit.modelUsed, ok: true, latencyMs: 1 }],
      };
    }
  }

  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx += 1) {
    if (externalSignal?.aborted) {
      throw new Error('Request cancelled by user.');
    }
    const model = modelsToTry[mIdx];
    const retries = model === 'local-deterministic' ? 0 : Math.max(0, routerConfig.maxRetries);

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (externalSignal?.aborted) {
        throw new Error('Request cancelled by user.');
      }
      const start = Date.now();
      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
      const timeoutHandle = setTimeout(() => controller.abort(), Math.max(500, routerConfig.timeoutMs));

      try {
        const output = await Promise.race([
          invoker(model, controller.signal),
          new Promise<never>((_, reject) => {
            controller.signal.addEventListener('abort', () => {
              reject(
                new Error(
                  externalSignal?.aborted
                    ? 'Request cancelled by user.'
                    : `Timeout after ${routerConfig.timeoutMs}ms on ${model}`
                )
              );
            });
          }),
        ]);

        clearTimeout(timeoutHandle);
        externalSignal?.removeEventListener('abort', onExternalAbort);
        const latencyMs = Math.max(1, Date.now() - start);
        const health = healthMap[model];
        if (health) {
          const prevCount = health.requests;
          health.requests += 1;
          health.avgLatencyMs = Math.round(
            (health.avgLatencyMs * prevCount + latencyMs) / health.requests
          );
          health.totalInputTokens += output.inputTokens;
          health.totalOutputTokens += output.outputTokens;
          health.estimatedCostUsd = Number(
            (health.estimatedCostUsd + estimateCostUsd(model, output.inputTokens, output.outputTokens)).toFixed(6)
          );
          health.status = 'healthy';
          health.lastCheckedAt = new Date().toISOString();
        }

        attempts.push({ model, ok: true, latencyMs });

        if (routerConfig.enableCache && cache && !routing.useSearchGrounding) {
          const cacheKey = cache.buildKey(query, model, memoryDigest);
          cache.set(cacheKey, model, output);
        }

        return {
          modelUsed: model,
          output,
          latencyMs,
          cached: false,
          fallbackUsed: mIdx > 0,
          attempts,
        };
      } catch (err) {
        clearTimeout(timeoutHandle);
        externalSignal?.removeEventListener('abort', onExternalAbort);
        if (externalSignal?.aborted) {
          throw new Error('Request cancelled by user.');
        }
        const latencyMs = Math.max(1, Date.now() - start);
        const errMsg = err instanceof Error ? err.message : String(err);
        attempts.push({ model, ok: false, error: errMsg, latencyMs });

        const health = healthMap[model];
        if (health) {
          health.requests += 1;
          health.failures += 1;
          health.lastError = errMsg;
          health.status = health.failures >= 2 ? 'offline' : 'degraded';
          health.lastCheckedAt = new Date().toISOString();
        }

        if (attempt < retries) {
          const backoffMs = Math.min(400, 50 * Math.pow(2, attempt));
          await new Promise((r) => setTimeout(r, backoffMs));
        }
      }
    }
  }

  throw new Error('All configured model providers and local fallback failed.');
}

export function shouldSkipEmbeddingLookup(params: {
  memoryEnabled: boolean;
  offlineMode: boolean;
  memories: MemoryItem[];
  query: string;
  requiredTools?: ToolRequirement[];
}): { skip: boolean; reason: string } {
  if (!params.memoryEnabled) {
    return { skip: true, reason: 'Memory disabled by permission setting.' };
  }
  if (params.offlineMode) {
    return { skip: true, reason: 'Offline mode active; lexical retrieval used.' };
  }

  const eligibleMemories = params.memories.filter((m) => m.approved && !m.encrypted && !m.sensitive);
  if (eligibleMemories.length === 0) {
    return { skip: true, reason: 'No searchable approved memories stored.' };
  }

  const hasStoredEmbeddings = eligibleMemories.some(
    (m) => Array.isArray(m.embedding) && m.embedding.length > 0
  );
  if (!hasStoredEmbeddings) {
    return { skip: true, reason: 'No memory vectors indexed; using zero-cost lexical retrieval.' };
  }

  const cleaned = params.query.trim();
  const isGreeting = /^(hi|hello|hey|namaste|good morning|good evening|thanks|thank you|shukriya|ok|okay)[!.\s]*$/i.test(cleaned);
  if (isGreeting && !(params.requiredTools ?? []).includes('memory_retrieval')) {
    return { skip: true, reason: 'Trivial greeting detected; skipped external embedding call.' };
  }

  const isPureArithmetic = evaluateSafeArithmetic(cleaned) !== null;
  if (isPureArithmetic && !(params.requiredTools ?? []).includes('memory_retrieval')) {
    return { skip: true, reason: 'Pure standalone arithmetic; skipped external embedding call.' };
  }

  return { skip: false, reason: 'Semantic memory embedding lookup justified.' };
}
