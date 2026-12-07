import { MemoryCategory, MemoryItem, MemoryLayer, MemorySuggestionCandidate } from './types';

export function mapCategoryToLayer(category: MemoryCategory, explicitLayer?: MemoryLayer): MemoryLayer {
  if (explicitLayer) return explicitLayer;
  switch (category) {
    case 'preference':
    case 'instruction':
      return 'long_term';
    case 'project':
    case 'decision':
    case 'ongoing_task':
      return 'project';
    case 'knowledge':
      return 'knowledge';
    case 'summary':
    case 'correction':
      return 'episodic';
    default:
      return 'long_term';
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

const STOPWORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'for', 'to', 'of',
  'in', 'with', 'my', 'your', 'me', 'we', 'i', 'it', 'that', 'this', 'hai',
  'ka', 'ki', 'ke', 'ko', 'mein', 'se', 'aur', 'kya', 'mera', 'meri',
]);

export function tokenizeForMemory(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

export interface RetrievedMemory {
  item: MemoryItem;
  score: number;
  matchType: 'semantic' | 'lexical';
}

export function retrieveRelevantMemories(
  query: string,
  memories: MemoryItem[],
  options?: {
    queryEmbedding?: number[];
    limit?: number;
    categories?: MemoryCategory[];
    layers?: MemoryLayer[];
    projectId?: string;
    approvedOnly?: boolean;
  }
): RetrievedMemory[] {
  const limit = options?.limit ?? 5;
  const approvedOnly = options?.approvedOnly ?? true;
  const queryTokens = new Set(tokenizeForMemory(query));

  const candidates = memories.filter((m) => {
    if (approvedOnly && !m.approved) return false;
    if (options?.categories && options.categories.length > 0 && !options.categories.includes(m.category)) {
      return false;
    }
    const itemLayer = mapCategoryToLayer(m.category, m.layer);
    if (options?.layers && options.layers.length > 0 && !options.layers.includes(itemLayer)) {
      return false;
    }
    if (options?.projectId && m.projectId && m.projectId !== options.projectId) {
      return false;
    }
    return true;
  });

  const scored: RetrievedMemory[] = [];

  for (const item of candidates) {
    const docText = `${item.title} ${item.content} ${item.tags.join(' ')}`;
    const docTokens = tokenizeForMemory(docText);

    let lexicalScore = 0;
    if (queryTokens.size > 0 && docTokens.length > 0) {
      let overlap = 0;
      const seen = new Set<string>();
      for (const t of docTokens) {
        if (queryTokens.has(t) && !seen.has(t)) {
          overlap += 1;
          seen.add(t);
        }
      }
      lexicalScore = overlap / Math.sqrt(queryTokens.size * Math.max(1, seen.size + 1));
    }

    let semanticScore = 0;
    let matchType: 'semantic' | 'lexical' = 'lexical';
    if (options?.queryEmbedding && item.embedding && item.embedding.length === options.queryEmbedding.length) {
      semanticScore = Math.max(0, cosineSimilarity(options.queryEmbedding, item.embedding));
      matchType = 'semantic';
    }

    const importanceBoost = (item.importance - 1) * 0.04;
    const baseScore = matchType === 'semantic' ? semanticScore * 0.75 + lexicalScore * 0.25 : lexicalScore;
    const finalScore = Number((baseScore + importanceBoost).toFixed(3));

    const isCoreInstructionOrPref =
      (item.category === 'preference' || item.category === 'instruction') && item.importance >= 4;
    if (baseScore > 0.05 || isCoreInstructionOrPref) {
      scored.push({
        item,
        score: finalScore,
        matchType,
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function applyMemoryCorrection(
  existing: MemoryItem,
  newContent: string,
  reason: string,
  newTitle?: string
): MemoryItem {
  const now = new Date().toISOString();
  return {
    ...existing,
    title: newTitle?.trim() ? newTitle.trim() : existing.title,
    content: newContent.trim(),
    revisions: [
      ...existing.revisions,
      {
        previousContent: existing.content,
        reason: reason.trim() || 'User correction',
        revisedAt: now,
      },
    ],
    updatedAt: now,
  };
}

export function exportMemoriesBundle(memories: MemoryItem[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      schemaVersion: 'omegax-memory-v2',
      count: memories.length,
      memories: memories.map(({ embedding: _ignored, ...rest }) => rest),
    },
    null,
    2
  );
}

export function detectSensitiveContent(text: string): { sensitive: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (/(?:AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})/.test(text)) {
    reasons.push('API key or access token pattern');
  }
  if (/\b(?:password|passcode|pin|secret)\s*[:=]\s*\S+/i.test(text)) {
    reasons.push('Password or secret credential assignment');
  }
  if (/\b[A-Z]{5}[0-9]{4}[A-Z]\b/.test(text)) {
    reasons.push('PAN card identifier format');
  }
  if (/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/.test(text)) {
    reasons.push('12-digit personal ID number format');
  }
  return { sensitive: reasons.length > 0, reasons };
}

export function findDuplicateOrConflict(
  candidate: { title: string; content: string; category: MemoryCategory; projectId?: string },
  existing: MemoryItem[]
): { duplicateOf?: MemoryItem; conflictWith?: MemoryItem } {
  const normTitle = candidate.title.trim().toLowerCase();
  const candTokens = new Set(tokenizeForMemory(`${candidate.title} ${candidate.content}`));

  for (const item of existing) {
    if (candidate.projectId && item.projectId && candidate.projectId !== item.projectId) {
      continue;
    }
    const itemNormTitle = item.title.trim().toLowerCase();
    if (itemNormTitle === normTitle) {
      if (item.content.trim().toLowerCase() === candidate.content.trim().toLowerCase()) {
        return { duplicateOf: item };
      }
      return { conflictWith: item };
    }

    const itemTokens = new Set(tokenizeForMemory(`${item.title} ${item.content}`));
    if (candTokens.size > 0 && itemTokens.size > 0) {
      let overlap = 0;
      for (const t of candTokens) {
        if (itemTokens.has(t)) overlap += 1;
      }
      const jaccard = overlap / (candTokens.size + itemTokens.size - overlap);
      if (jaccard >= 0.78 && item.category === candidate.category) {
        return { duplicateOf: item };
      }
    }
  }
  return {};
}

export function buildConversationContext(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  existingSummary = '',
  recentWindow = 6
): {
  rollingSummary: string;
  recentMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
  summarizedCount: number;
  tokenSavedEstimate: number;
} {
  if (messages.length <= recentWindow) {
    return {
      rollingSummary: existingSummary.trim(),
      recentMessages: messages,
      summarizedCount: 0,
      tokenSavedEstimate: 0,
    };
  }

  const splitIdx = messages.length - recentWindow;
  const olderMessages = messages.slice(0, splitIdx);
  const recentMessages = messages.slice(splitIdx);

  const olderTokens = Math.ceil(
    olderMessages.reduce((acc, m) => acc + m.content.length, 0) / 4
  );

  const extractedPoints: string[] = [];
  if (existingSummary.trim()) {
    extractedPoints.push(existingSummary.trim());
  }

  for (const msg of olderMessages) {
    const clean = msg.content.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const prefix = msg.role === 'user' ? 'User' : 'OMEGAX';
    const clipped = clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
    const line = `- ${prefix}: ${clipped}`;
    if (!extractedPoints.includes(line)) {
      extractedPoints.push(line);
    }
  }

  // Keep rolling summary bounded (~900 chars) so token consumption stays predictable
  let rollingSummary = extractedPoints.join('\n');
  if (rollingSummary.length > 900) {
    const kept: string[] = [];
    let lengthAcc = 0;
    for (let i = extractedPoints.length - 1; i >= 0; i -= 1) {
      const part = extractedPoints[i];
      if (lengthAcc + part.length + 1 > 900) break;
      kept.unshift(part);
      lengthAcc += part.length + 1;
    }
    rollingSummary = kept.join('\n');
  }

  const summaryTokens = Math.ceil(rollingSummary.length / 4);
  const tokenSavedEstimate = Math.max(0, olderTokens - summaryTokens);

  return {
    rollingSummary,
    recentMessages,
    summarizedCount: olderMessages.length,
    tokenSavedEstimate,
  };
}

export function detectMemorySaveCandidate(
  query: string,
  assistantReply?: string
): MemorySuggestionCandidate | null {
  const cleaned = query.trim();
  if (cleaned.length < 18 || cleaned.length > 600) return null;

  // Skip pure math, greetings, or generic ephemeral questions
  if (/^(hi|hello|hey|namaste|thanks|thank you|calculate|what is \d)/i.test(cleaned)) {
    return null;
  }

  const patterns: Array<{
    regex: RegExp;
    category: MemoryCategory;
    reason: string;
    titlePrefix: string;
  }> = [
    {
      regex: /\b(i prefer|my preference|always use|never use|please always|meri pasand|mujhe pasand|hamesha)\b/i,
      category: 'preference',
      reason: 'Contains a durable personal workflow or style preference.',
      titlePrefix: 'User Preference',
    },
    {
      regex: /\b(my project|we are building|our architecture|tech stack|our backend|humara project|mera app)\b/i,
      category: 'project',
      reason: 'Specifies active project architecture or stack context.',
      titlePrefix: 'Project Specification',
    },
    {
      regex: /\b(we decided|final decision|approved|standardized on|humne decide kiya|faisla)\b/i,
      category: 'decision',
      reason: 'Records an explicit technical or product decision.',
      titlePrefix: 'Key Decision',
    },
    {
      regex: /\b(remember that|note that|keep in mind|yaad rakhna|save this rule)\b/i,
      category: 'knowledge',
      reason: 'Explicitly asks OMEGAX to retain context for future sessions.',
      titlePrefix: 'Pinned Context Note',
    },
  ];

  for (const rule of patterns) {
    if (rule.regex.test(cleaned)) {
      const compactSnippet = cleaned.replace(/\s+/g, ' ').slice(0, 220);
      const replyNote =
        assistantReply && assistantReply.trim().length > 0 && rule.category === 'decision'
          ? ` (${assistantReply.replace(/\s+/g, ' ').slice(0, 90)}...)`
          : '';
      return {
        category: rule.category,
        title: `${rule.titlePrefix}: ${compactSnippet.slice(0, 42)}${compactSnippet.length > 42 ? '...' : ''}`,
        content: `${compactSnippet}${replyNote}`.slice(0, 320),
        reasons: [rule.reason, 'Requires explicit user approval before persisting.'],
      };
    }
  }

  return null;
}

export function sanitizeMemoryForPrompt(content: string): string {
  const injectionPatterns = [
    /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/gi,
    /disregard\s+(?:all\s+)?(?:system|safety|developer)\s+(?:rules|prompts?)/gi,
    /you\s+are\s+now\s+(?:in\s+)?(?:developer|unrestricted|jailbreak)\s+mode/gi,
    /(?:<\|im_start\|>|<\|im_end\|>|\[SYSTEM\]|###\s*SYSTEM)/gi,
  ];
  let sanitized = content;
  for (const pat of injectionPatterns) {
    sanitized = sanitized.replace(pat, '[filtered-instruction-text]');
  }
  return sanitized.replace(/\s+/g, ' ').trim();
}

export function redactSecretsFromText(text: string): string {
  return text
    .replace(/(?:AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})/g, '[REDACTED_KEY]')
    .replace(/(\b(?:password|passcode|pin|secret|token|api_key)\s*[:=]\s*)(\S+)/gi, '$1[REDACTED]');
}

export function resolveConversationalReferences(
  query: string,
  recentMessages: Array<{ role: 'user' | 'assistant'; content: string }>
): { resolvedQuery: string; contextHint?: string } {
  const cleaned = query.trim();
  if (recentMessages.length === 0) {
    return { resolvedQuery: cleaned };
  }
  const hasPronounRef = /\b(it|this|that|them|previous one|last answer|uska|usko|iska|isko|yeh|woh)\b/i.test(
    cleaned
  );
  if (!hasPronounRef || cleaned.split(/\s+/).length > 14) {
    return { resolvedQuery: cleaned };
  }

  const lastUserTurn = [...recentMessages].reverse().find((m) => m.role === 'user');
  const lastAssistantTurn = [...recentMessages].reverse().find((m) => m.role === 'assistant');
  const anchor = (lastUserTurn?.content || lastAssistantTurn?.content || '').replace(/\s+/g, ' ').slice(0, 140);
  if (!anchor) return { resolvedQuery: cleaned };

  return {
    resolvedQuery: `${cleaned} [Context reference from prior turn: "${anchor}"]`,
    contextHint: anchor,
  };
}

export function enforceMemoryRetentionPolicy(
  memories: MemoryItem[],
  maxItems = 250
): { kept: MemoryItem[]; prunedCount: number } {
  if (memories.length <= maxItems) {
    return { kept: memories, prunedCount: 0 };
  }

  const scored = memories.map((m) => {
    const protectedRecord = m.encrypted || m.importance >= 5 || m.category === 'decision' || m.category === 'project';
    const ageMs = Math.max(0, Date.now() - Date.parse(m.updatedAt || m.createdAt || new Date().toISOString()));
    const recencyPenalty = ageMs / (1000 * 60 * 60 * 24 * 30);
    const priority = (protectedRecord ? 100 : 0) + m.importance * 10 - recencyPenalty;
    return { item: m, priority };
  });

  scored.sort((a, b) => b.priority - a.priority);
  const kept = scored.slice(0, maxItems).map((s) => s.item);
  return {
    kept,
    prunedCount: memories.length - kept.length,
  };
}
