import { detectLanguage } from './languageDetector';
import {
  VoiceHistoryEntry,
  VoicePreferences,
  VoiceTranscriptSegment,
} from './types';

export type VoiceCommandType =
  | 'new_conversation'
  | 'open_screen'
  | 'web_search'
  | 'document_query'
  | 'summarize'
  | 'read_aloud'
  | 'stop_speaking'
  | 'speed_change'
  | 'set_reminder'
  | 'none';

export interface ParsedVoiceCommand {
  command: VoiceCommandType;
  targetScreen?: string;
  argument?: string;
  speedDelta?: number;
  requiresConfirmation: boolean;
  summary: string;
}

export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  voice: 'Kore',
  speed: 1.0,
  style: 'Clear, articulate bilingual assistant',
  autoDetectLanguage: true,
  continuousMode: false,
  vadAutoStop: true,
  silenceTimeoutMs: 1400,
  saveTranscriptHistory: true,
  retentionDays: 30,
  latencyBudgetMs: 3500,
};

export function parseVoiceCommand(transcript: string): ParsedVoiceCommand {
  const clean = transcript.trim();
  const lower = clean.toLowerCase();

  if (/^(stop|ruko|band karo|quiet|silence|chup)\b/.test(lower)) {
    return {
      command: 'stop_speaking',
      requiresConfirmation: false,
      summary: 'Stop active voice playback',
    };
  }

  if (/\b(new conversation|new chat|naya chat|nayi baat)\b/.test(lower)) {
    return {
      command: 'new_conversation',
      requiresConfirmation: false,
      summary: 'Start a fresh conversation session',
    };
  }

  if (/\b(speak faster|faster voice|tez bolo|speed up)\b/.test(lower)) {
    return {
      command: 'speed_change',
      speedDelta: 0.15,
      requiresConfirmation: false,
      summary: 'Increase speech playback speed',
    };
  }

  if (/\b(speak slower|slower voice|dheere bolo|slow down)\b/.test(lower)) {
    return {
      command: 'speed_change',
      speedDelta: -0.15,
      requiresConfirmation: false,
      summary: 'Decrease speech playback speed',
    };
  }

  const openMatch =
    /\b(?:open|go to|show|kholo)\s+(chat|research|memory|voice|documents?|agents?|coding|code|tutor|education|market|stocks|security|router|vision|decisions?|creative|studio|computer|browser|desktop|architecture)\b/.exec(
      lower
    );
  if (openMatch) {
    const raw = openMatch[1];
    const screenMap: Record<string, string> = {
      chat: 'chat',
      research: 'research',
      memory: 'memory',
      voice: 'voice',
      document: 'documents',
      documents: 'documents',
      agent: 'agents',
      agents: 'agents',
      coding: 'coding',
      code: 'coding',
      tutor: 'education',
      education: 'education',
      market: 'market',
      stocks: 'market',
      security: 'security',
      router: 'router',
      vision: 'vision',
      decision: 'decision',
      decisions: 'decision',
      creative: 'creative',
      studio: 'creative',
      computer: 'computer',
      browser: 'computer',
      desktop: 'computer',
      architecture: 'architecture',
    };
    const targetScreen = screenMap[raw] ?? 'chat';
    return {
      command: 'open_screen',
      targetScreen,
      requiresConfirmation: false,
      summary: `Navigate to ${targetScreen} workspace`,
    };
  }

  if (/\b(set a? ?reminder|remind me|yaad dilana)\b/.test(lower)) {
    return {
      command: 'set_reminder',
      argument: clean,
      requiresConfirmation: true,
      summary: `Save reminder to Memory Brain: "${clean}"`,
    };
  }

  if (/^(ask document|check document|document mein dekho|from my document)\b/.test(lower)) {
    const query = clean.replace(/^(ask document|check document|document mein dekho|from my document)\s*:?\s*/i, '');
    return {
      command: 'document_query',
      argument: query || clean,
      requiresConfirmation: false,
      summary: `Query uploaded documents: "${query || clean}"`,
    };
  }

  if (/^(search the web|web search|search for|research)\b/.test(lower)) {
    const query = clean.replace(/^(search the web|web search|search for|research)\s*(for|about)?\s*/i, '');
    return {
      command: 'web_search',
      argument: query || clean,
      requiresConfirmation: false,
      summary: `Run grounded web research: "${query || clean}"`,
    };
  }

  if (/^(read aloud|read the document|padh ke sunao)\b/.test(lower)) {
    return {
      command: 'read_aloud',
      requiresConfirmation: false,
      summary: 'Read latest assistant response aloud',
    };
  }

  if (/^(summarize|summary|saaransh)\b/.test(lower)) {
    return {
      command: 'summarize',
      argument: clean,
      requiresConfirmation: false,
      summary: 'Summarize current context',
    };
  }

  return {
    command: 'none',
    requiresConfirmation: false,
    summary: 'Conversational voice prompt',
  };
}

export function normalizeTranscriptAndSegment(raw: string): {
  cleaned: string;
  segments: VoiceTranscriptSegment[];
} {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return { cleaned: '', segments: [] };

  const withPunctuation = /[.?!।]$/.test(trimmed) ? trimmed : `${trimmed}.`;
  const capitalized = withPunctuation.charAt(0).toUpperCase() + withPunctuation.slice(1);

  const rawParts = capitalized
    .split(/(?<=[.?!।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const segments: VoiceTranscriptSegment[] = rawParts.map((part) => ({
    text: part,
    language: detectLanguage(part).language,
  }));

  return { cleaned: capitalized, segments };
}

export function estimateAudioActivityRms(samples: ArrayLike<number>): {
  rms: number;
  db: number;
  isSpeechLikely: boolean;
} {
  if (!samples || samples.length === 0) {
    return { rms: 0, db: -100, isSpeechLikely: false };
  }
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i];
    sumSq += v * v;
  }
  const rms = Number(Math.sqrt(sumSq / samples.length).toFixed(4));
  const db = rms > 0 ? Number((20 * Math.log10(rms)).toFixed(1)) : -100;
  return {
    rms,
    db,
    isSpeechLikely: rms >= 0.015,
  };
}

export function isRepeatedTurnDuplicate(
  transcript: string,
  history: VoiceHistoryEntry[],
  windowMs = 6000
): boolean {
  const latest = history[0];
  if (!latest) return false;
  const elapsed = Math.abs(Date.now() - Date.parse(latest.createdAt));
  return (
    elapsed <= windowMs &&
    latest.userText.trim().toLowerCase() === transcript.trim().toLowerCase()
  );
}

export function applyVoiceRetentionPolicy(
  history: VoiceHistoryEntry[],
  retentionDays: number
): VoiceHistoryEntry[] {
  if (retentionDays <= 0) return [];
  const cutoff = Date.now() - retentionDays * 86400 * 1000;
  return history.filter((item) => Date.parse(item.createdAt) >= cutoff);
}

