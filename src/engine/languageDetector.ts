import { LanguageAnalysis } from './types';

const HINGLISH_MARKERS = new Set([
  'kya', 'hai', 'hain', 'kaise', 'kaisa', 'kaisi', 'mujhe', 'mujhko', 'chahiye',
  'batao', 'bataiye', 'samjhao', 'samjha', 'bhai', 'yaar', 'nahi', 'nahin', 'haan',
  'aur', 'lekin', 'magar', 'agar', 'toh', 'karo', 'karna', 'karein', 'kar',
  'hoga', 'hogi', 'honge', 'mein', 'mera', 'meri', 'mere', 'tumhara', 'aapka',
  'apna', 'sab', 'kuch', 'bahut', 'zyada', 'kam', 'achha', 'accha', 'theek',
  'sahi', 'galat', 'banaya', 'banana', 'banao', 'kaam', 'waqt', 'samay',
  'zaroori', 'kyunki', 'isliye', 'kab', 'kahan', 'kaun', 'kitna', 'kitne',
  'kitni', 'kyu', 'kyon', 'matlab', 'dekho', 'suno', 'likho', 'padho',
  'yaad', 'madad', 'plan', 'hisab', 'ganit', 'faisla', 'jaankari', 'kripaya',
  'dhanyawad', 'shukriya', 'namaste', 'pehle', 'baad', 'abhi', 'kal', 'aaj',
  'wale', 'wala', 'wali', 'isse', 'usko', 'unka', 'hamara', 'hum', 'aap', 'tum',
]);

const ENGLISH_STOPWORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'what', 'how', 'why', 'when', 'where',
  'which', 'who', 'can', 'could', 'would', 'should', 'please', 'explain',
  'calculate', 'analyze', 'compare', 'create', 'build', 'write', 'about',
  'with', 'from', 'that', 'this', 'have', 'for', 'and', 'but', 'not',
]);

export function detectLanguage(text: string): LanguageAnalysis {
  const cleaned = text.trim();
  if (!cleaned) {
    return {
      language: 'english',
      confidence: 0.5,
      devanagariRatio: 0,
      hinglishHits: [],
      guidance: 'Respond clearly in natural English.',
    };
  }

  let devanagariCount = 0;
  let latinCount = 0;

  for (const ch of cleaned) {
    const code = ch.charCodeAt(0);
    if (code >= 0x0900 && code <= 0x097f) {
      devanagariCount += 1;
    } else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      latinCount += 1;
    }
  }

  const totalAlpha = devanagariCount + latinCount;
  const devanagariRatio = totalAlpha > 0 ? devanagariCount / totalAlpha : 0;

  const tokens = cleaned
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const hinglishHits = Array.from(
    new Set(tokens.filter((token) => HINGLISH_MARKERS.has(token)))
  );
  const englishHits = tokens.filter((token) => ENGLISH_STOPWORDS.has(token));

  // Pure or predominantly Devanagari Hindi
  if (devanagariRatio >= 0.45) {
    const isMixed = latinCount > 4 && englishHits.length >= 2;
    return {
      language: isMixed ? 'hinglish' : 'hindi',
      confidence: Number(Math.min(0.98, 0.7 + devanagariRatio * 0.28).toFixed(2)),
      devanagariRatio: Number(devanagariRatio.toFixed(2)),
      hinglishHits,
      guidance: isMixed
        ? 'User wrote mixed Hindi (Devanagari) and English. Respond naturally in clear Hindi/Hinglish matching their technical terms.'
        : 'User wrote in Hindi (Devanagari). Respond naturally in clear, polite, accurate Hindi (Devanagari), preserving technical terms cleanly.',
    };
  }

  // Some Devanagari mixed with Latin script
  if (devanagariCount > 0 && latinCount > 0) {
    return {
      language: 'hinglish',
      confidence: 0.88,
      devanagariRatio: Number(devanagariRatio.toFixed(2)),
      hinglishHits,
      guidance:
        'User wrote in Hinglish (Hindi + English mix). Respond naturally in clear Hinglish so technical clarity and conversational warmth stay aligned.',
    };
  }

  // Romanized Hinglish detection
  const hinglishScore = tokens.length > 0 ? hinglishHits.length / tokens.length : 0;
  if (hinglishHits.length >= 2 || (hinglishHits.length === 1 && tokens.length <= 5 && hinglishScore >= 0.2)) {
    const confidence = Math.min(0.96, 0.65 + hinglishHits.length * 0.08);
    return {
      language: 'hinglish',
      confidence: Number(confidence.toFixed(2)),
      devanagariRatio: 0,
      hinglishHits,
      guidance:
        'User wrote in Romanized Hinglish. Respond naturally in crisp, intelligible Hinglish (Roman Hindi + English technical terms).',
    };
  }

  return {
    language: 'english',
    confidence: Number(Math.min(0.97, 0.72 + Math.min(englishHits.length, 5) * 0.05).toFixed(2)),
    devanagariRatio: 0,
    hinglishHits: [],
    guidance: 'Respond clearly and concisely in natural English.',
  };
}
