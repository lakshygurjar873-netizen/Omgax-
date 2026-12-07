import { GroundingSource, MemoryItem, SelfCheckFinding, SelfCheckReport } from './types';

// Safe recursive-descent arithmetic expression parser (no eval or Function)
export function evaluateSafeArithmetic(expr: string): number | null {
  const sanitized = expr.replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/').trim();
  if (!/^[0-9+\-*/().\s^%]+$/.test(sanitized) || sanitized.length === 0 || sanitized.length > 120) {
    return null;
  }

  // Handle "X% of Y" separately before calling, or simple binary expressions
  let pos = 0;

  const skipWhitespace = () => {
    while (pos < sanitized.length && /\s/.test(sanitized[pos])) pos += 1;
  };

  const parseExpression = (): number => {
    let value = parseTerm();
    while (true) {
      skipWhitespace();
      if (sanitized[pos] === '+') {
        pos += 1;
        value += parseTerm();
      } else if (sanitized[pos] === '-') {
        pos += 1;
        value -= parseTerm();
      } else {
        break;
      }
    }
    return value;
  };

  const parseTerm = (): number => {
    let value = parsePower();
    while (true) {
      skipWhitespace();
      if (sanitized[pos] === '*') {
        pos += 1;
        value *= parsePower();
      } else if (sanitized[pos] === '/') {
        pos += 1;
        const divisor = parsePower();
        if (divisor === 0) throw new Error('Division by zero');
        value /= divisor;
      } else if (sanitized[pos] === '%') {
        pos += 1;
        const divisor = parsePower();
        if (divisor === 0) throw new Error('Modulo by zero');
        value %= divisor;
      } else {
        break;
      }
    }
    return value;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    skipWhitespace();
    if (sanitized[pos] === '^') {
      pos += 1;
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    skipWhitespace();
    if (sanitized[pos] === '-') {
      pos += 1;
      return -parseUnary();
    }
    if (sanitized[pos] === '+') {
      pos += 1;
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    skipWhitespace();
    if (sanitized[pos] === '(') {
      pos += 1;
      const val = parseExpression();
      skipWhitespace();
      if (sanitized[pos] !== ')') throw new Error('Unmatched parenthesis');
      pos += 1;
      return val;
    }

    const start = pos;
    let sawDigit = false;
    let sawDot = false;
    while (pos < sanitized.length) {
      const ch = sanitized[pos];
      if (ch >= '0' && ch <= '9') {
        sawDigit = true;
        pos += 1;
      } else if (ch === '.' && !sawDot) {
        sawDot = true;
        pos += 1;
      } else {
        break;
      }
    }

    if (!sawDigit) throw new Error('Expected number');
    const num = Number(sanitized.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    return num;
  };

  try {
    const result = parseExpression();
    skipWhitespace();
    if (pos !== sanitized.length || !Number.isFinite(result)) {
      return null;
    }
    return Number(result.toFixed(6));
  } catch {
    return null;
  }
}

export function extractArithmeticExpressions(text: string): Array<{ expression: string; expected: number }> {
  const results: Array<{ expression: string; expected: number }> = [];
  const seen = new Set<string>();

  // Match "X% of Y" and prepare normalized copy for compound expressions like "(125 * 48) + 20% of 450"
  const pctRegex = /(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:,\d{3})*(?:\.\d+)?)/gi;
  const substitutedFragments = new Set<string>();
  const normalizedForCompound = text.replace(pctRegex, (_full, pctRaw: string, baseRaw: string) => {
    const cleanBase = baseRaw.replace(/,/g, '');
    const sub = `((${pctRaw} / 100) * ${cleanBase})`;
    substitutedFragments.add(sub);
    return sub;
  });

  let pctMatch: RegExpExecArray | null;
  pctRegex.lastIndex = 0;
  while ((pctMatch = pctRegex.exec(text)) !== null) {
    const pct = Number(pctMatch[1]);
    const base = Number(pctMatch[2].replace(/,/g, ''));
    if (Number.isFinite(pct) && Number.isFinite(base)) {
      const expected = Number(((pct / 100) * base).toFixed(6));
      const expr = `${pct}% of ${base}`;
      if (!seen.has(expr)) {
        seen.add(expr);
        results.push({ expression: expr, expected });
      }
    }
  }

  // Match binary/grouped arithmetic (including balanced parentheses around substituted percentages)
  const exprRegex = /(?:\(\s*)*\d+(?:,\d{3})*(?:\.\d+)?(?:\s*\))*(?:\s*[+\-*/^×÷]\s*(?:\(\s*)*\d+(?:,\d{3})*(?:\.\d+)?(?:\s*\))*)+/g;
  let match: RegExpExecArray | null;
  while ((match = exprRegex.exec(normalizedForCompound)) !== null) {
    const candidate = match[0].trim();
    if (substitutedFragments.has(candidate)) {
      continue;
    }
    // Skip date-like patterns such as 2026-12-05 or 12/05/2026
    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(candidate) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(candidate)) {
      continue;
    }
    const evaluated = evaluateSafeArithmetic(candidate);
    if (evaluated !== null && !seen.has(candidate)) {
      seen.add(candidate);
      results.push({ expression: candidate, expected: evaluated });
    }
  }

  return results.slice(0, 6);
}

function extractNumbersFromText(text: string): number[] {
  const matches = text.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/g) ?? [];
  return matches.map(Number).filter(Number.isFinite);
}

const CONTRADICTION_PAIRS: Array<[string[], string[]]> = [
  [['postgresql', 'postgres'], ['mongodb', 'mysql', 'sqlite']],
  [['kotlin', 'jetpack compose'], ['flutter', 'react native']],
  [['hindi'], ['french only', 'spanish only']],
  [['vegetarian', 'veg'], ['non-veg', 'chicken', 'beef', 'mutton']],
  [['dark mode'], ['light mode only']],
  [['offline first', 'local first'], ['cloud only']],
];

export function detectMemoryContradictions(
  responseText: string,
  memories: MemoryItem[]
): Array<{ memoryId: string; memoryTitle: string; detail: string }> {
  const lowerResponse = responseText.toLowerCase();
  const contradictions: Array<{ memoryId: string; memoryTitle: string; detail: string }> = [];

  for (const mem of memories) {
    if (!mem.approved) continue;
    if (mem.category !== 'decision' && mem.category !== 'preference' && mem.category !== 'project') {
      continue;
    }
    const lowerMem = `${mem.title} ${mem.content}`.toLowerCase();

    for (const [groupA, groupB] of CONTRADICTION_PAIRS) {
      const memInA = groupA.some((kw) => lowerMem.includes(kw));
      const memInB = groupB.some((kw) => lowerMem.includes(kw));

      if (memInA && groupB.some((kw) => lowerResponse.includes(kw))) {
        const hit = groupB.find((kw) => lowerResponse.includes(kw));
        contradictions.push({
          memoryId: mem.id,
          memoryTitle: mem.title,
          detail: `Response mentions "${hit}", which may conflict with stored ${mem.category} "${mem.title}".`,
        });
      } else if (memInB && groupA.some((kw) => lowerResponse.includes(kw))) {
        const hit = groupA.find((kw) => lowerResponse.includes(kw));
        contradictions.push({
          memoryId: mem.id,
          memoryTitle: mem.title,
          detail: `Response mentions "${hit}", which may conflict with stored ${mem.category} "${mem.title}".`,
        });
      }
    }
  }

  return contradictions;
}

export function analyzeClaimsAndAssumptions(params: {
  query: string;
  responseText: string;
  calculatedChecks: Array<{ expression: string; expected: number; matchedInText: boolean }>;
  memories: MemoryItem[];
  sources: GroundingSource[];
  isOfflineFallback?: boolean;
}): {
  verifiedClaims: string[];
  estimates: string[];
  assumptions: string[];
  unsupportedClaims: string[];
} {
  const verifiedClaims: string[] = [];
  const estimates: string[] = [];
  const assumptions: string[] = [];
  const unsupportedClaims: string[] = [];

  // Strip fenced code blocks so code comments/snippets aren't misread as factual claims
  const prose = params.responseText.replace(/```[\s\S]*?```/g, ' ');
  const sentences = prose
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.replace(/^[-*#\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 16);

  const hasGroundedSources = params.sources.length > 0;
  const approvedMemTokens = params.memories
    .filter((m) => m.approved && !m.encrypted)
    .map((m) => ({
      title: m.title.toLowerCase(),
      words: m.content
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length >= 4),
    }));

  for (const calc of params.calculatedChecks) {
    if (calc.matchedInText) {
      verifiedClaims.push(`Calculated ${calc.expression} = ${calc.expected} (verified independently).`);
    }
  }

  for (const sentence of sentences) {
    const lower = sentence.toLowerCase();

    // Detect fabricated device/external execution claims
    if (
      /\b(i have set (?:an?|your) alarm|i (?:have )?called|i sent (?:an?|the) sms|alarm has been set on your phone|opened whatsapp on your device)\b/i.test(
        sentence
      )
    ) {
      unsupportedClaims.push(
        `Claimed direct Android device execution without a native bridge confirmation: "${sentence.slice(0, 120)}"`
      );
      continue;
    }

    // Separate numeric/time estimates from general assumptions
    if (
      /\b(roughly|approximately|approx|estimated|estimate|around|between\s+\d+\s+and\s+\d+|projected|forecast|lagbhag|andazan)\b/i.test(
        lower
      ) &&
      /\d/.test(sentence)
    ) {
      estimates.push(sentence.slice(0, 160));
      continue;
    }

    // Check assumption / conditional language
    if (
      /\b(assume|assuming|might|could|likely|probably|typically|depends on|may vary|roughly|approximately|approx|estimated|maan lete|shayad|ho sakta)\b/i.test(
        lower
      )
    ) {
      assumptions.push(sentence.slice(0, 160));
      continue;
    }

    // Check if backed by grounding source or approved memory
    const backedBySource =
      hasGroundedSources &&
      (/\b(according to|source|reported|study|docs|cited|http)\b/i.test(lower) ||
        /\[\d+\]/.test(sentence) ||
        /\b\d+(?:\.\d+)?%\b/.test(sentence));

    const backedByMemory = approvedMemTokens.some(
      (mem) =>
        lower.includes(mem.title) ||
        mem.words.filter((w) => lower.includes(w)).length >= 2
    );

    if (backedBySource || backedByMemory) {
      verifiedClaims.push(sentence.slice(0, 160));
      continue;
    }

    // Detect assertive stats / current-year facts presented with zero citations
    const assertiveStatOrRecentFact =
      (/\b\d+(?:\.\d+)?%\b/.test(sentence) ||
        /\b(2025|2026|benchmark|market share|latest release|ranked #?1|studies show|research proves)\b/i.test(lower)) &&
      !params.calculatedChecks.some((c) => sentence.includes(String(c.expected)));

    if (assertiveStatOrRecentFact && (!hasGroundedSources || params.isOfflineFallback)) {
      unsupportedClaims.push(sentence.slice(0, 160));
    }
  }

  return {
    verifiedClaims: Array.from(new Set(verifiedClaims)).slice(0, 5),
    estimates: Array.from(new Set(estimates)).slice(0, 5),
    assumptions: Array.from(new Set(assumptions)).slice(0, 5),
    unsupportedClaims: Array.from(new Set(unsupportedClaims)).slice(0, 5),
  };
}

export function runSelfCheck(params: {
  query: string;
  responseText: string;
  memories: MemoryItem[];
  sources?: GroundingSource[];
  usedSearchGrounding?: boolean;
  isOfflineFallback?: boolean;
}): SelfCheckReport {
  const findings: SelfCheckFinding[] = [];
  const calculatedChecks: Array<{ expression: string; expected: number; matchedInText: boolean }> = [];

  // 1. Independent calculation check across query + response
  const queryExprs = extractArithmeticExpressions(params.query);
  const responseNumbers = extractNumbersFromText(params.responseText);

  for (const item of queryExprs) {
    const matched = responseNumbers.some((n) => Math.abs(n - item.expected) < 0.01);
    calculatedChecks.push({
      expression: item.expression,
      expected: item.expected,
      matchedInText: matched,
    });
  }

  if (calculatedChecks.length > 0) {
    const allMatched = calculatedChecks.every((c) => c.matchedInText);
    findings.push({
      check: 'Independent Calculation Verification',
      status: allMatched ? 'passed' : 'failed',
      detail: allMatched
        ? `Verified ${calculatedChecks.length} expression(s) independently.`
        : `Discrepancy detected: expected ${calculatedChecks.map((c) => `${c.expression} = ${c.expected}`).join('; ')}.`,
    });
  } else {
    findings.push({
      check: 'Independent Calculation Verification',
      status: 'passed',
      detail: 'No arithmetic discrepancy found.',
    });
  }

  // 2. Memory & Decision Contradiction Check
  const memoryContradictions = detectMemoryContradictions(params.responseText, params.memories);
  findings.push({
    check: 'Memory & Decision Alignment',
    status: memoryContradictions.length > 0 ? 'warning' : 'passed',
    detail:
      memoryContradictions.length > 0
        ? `${memoryContradictions.length} potential contradiction(s) against stored memory.`
        : 'Consistent with stored user preferences and project decisions.',
  });

  // 3. Factual Grounding & Assumption Check
  const sources = params.sources ?? [];
  const asksRecentFact = /\b(today|latest|current|2026|2025|price|news|score|winner|taaza|abhi)\b/i.test(
    params.query
  );
  const expressesUncertainty = /\b(uncertain|cannot verify|not enough information|may vary|might|approx|depends|unverified|confirm nahi)\b/i.test(
    params.responseText
  );

  let groundingStatus: 'passed' | 'warning' | 'failed' = 'passed';
  let groundingDetail = 'Claims appear bounded and internally consistent.';

  if (params.isOfflineFallback) {
    groundingStatus = 'warning';
    groundingDetail = 'Generated by Local Deterministic Engine without live cloud verification.';
  } else if (asksRecentFact && sources.length === 0 && !expressesUncertainty) {
    groundingStatus = 'warning';
    groundingDetail = 'Time-sensitive query answered without external search citations; verify current figures.';
  } else if (sources.length > 0) {
    groundingDetail = `Grounded with ${sources.length} external web source(s).`;
  }

  findings.push({
    check: 'Assumption & Grounding Audit',
    status: groundingStatus,
    detail: groundingDetail,
  });

  // 4. Fact vs. Assumption & Unsupported Claim Analysis
  const claimAudit = analyzeClaimsAndAssumptions({
    query: params.query,
    responseText: params.responseText,
    calculatedChecks,
    memories: params.memories,
    sources,
    isOfflineFallback: params.isOfflineFallback,
  });

  if (claimAudit.unsupportedClaims.length > 0) {
    findings.push({
      check: 'Fact vs. Estimate vs. Assumption Separation',
      status: 'warning',
      detail: `${claimAudit.unsupportedClaims.length} assertive claim(s) lack grounded citations or tool output (${claimAudit.verifiedClaims.length} verified, ${claimAudit.estimates.length} estimate(s), ${claimAudit.assumptions.length} assumption(s)).`,
    });
  } else {
    findings.push({
      check: 'Fact vs. Estimate vs. Assumption Separation',
      status: 'passed',
      detail: `${claimAudit.verifiedClaims.length} verified fact(s), ${claimAudit.estimates.length} estimate(s), ${claimAudit.assumptions.length} assumption(s), 0 unsupported claims.`,
    });
  }

  // 5. Overall status & calibrated confidence
  const hasFailed = findings.some((f) => f.status === 'failed');
  const hasWarning = findings.some((f) => f.status === 'warning');

  let overallStatus: SelfCheckReport['overallStatus'] = 'verified';
  let confidenceScore = 0.92;
  let uncertaintyNotice: string | null = null;

  if (hasFailed) {
    overallStatus = 'contradiction_detected';
    confidenceScore = 0.45;
    uncertaintyNotice =
      'Self-check detected an arithmetic or logical mismatch against independent evaluation. Review verified calculation values.';
  } else if (memoryContradictions.length > 0) {
    overallStatus = 'contradiction_detected';
    confidenceScore = 0.62;
    uncertaintyNotice = memoryContradictions.map((c) => c.detail).join(' ');
  } else if (hasWarning || expressesUncertainty) {
    overallStatus = expressesUncertainty ? 'uncertain' : 'caution';
    confidenceScore = params.isOfflineFallback ? 0.65 : 0.74;
    uncertaintyNotice = expressesUncertainty
      ? 'Response explicitly notes uncertainty or missing context.'
      : claimAudit.unsupportedClaims.length > 0
        ? 'Some numeric or time-sensitive claims could not be verified against cited sources and are flagged as ungrounded.'
        : groundingDetail;
  }

  return {
    overallStatus,
    confidenceScore: Number(confidenceScore.toFixed(2)),
    calculatedChecks,
    memoryContradictions,
    findings,
    uncertaintyNotice,
    verifiedClaims: claimAudit.verifiedClaims,
    estimates: claimAudit.estimates,
    assumptions: claimAudit.assumptions,
    unsupportedClaims: claimAudit.unsupportedClaims,
  };
}
