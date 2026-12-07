import { ResearchMode, ResearchRecord, ResearchSourceQuality } from './types';

export function selectResearchMode(query: string): ResearchMode {
  const lower = query.toLowerCase();
  if (/\b(vs|versus|compare|comparison|better than|trade-off)\b/.test(lower)) return 'comparative';
  if (/\b(paper|study|journal|peer-reviewed|academic|meta-analysis|arxiv)\b/.test(lower)) return 'academic';
  if (/\b(today|breaking|news|this week|announcement|earnings|2026)\b/.test(lower)) return 'news';
  if (/\b(sdk|api|framework|benchmark|compiler|database|architecture|kotlin|android)\b/.test(lower)) return 'technology';
  if (/\b(quick|brief|fast|tldr|short)\b/.test(lower)) return 'quick';
  if (/\b(deep|comprehensive|thorough|detailed|exhaustively)\b/.test(lower)) return 'deep';
  return 'standard';
}

export function identifyInformationGaps(query: string, mode: ResearchMode): string[] {
  const gaps: string[] = [];
  const lower = query.toLowerCase();
  if (/\b(2025|2026|latest|current|recent|today|taaza)\b/.test(lower)) {
    gaps.push('Verify current publication dates and most recent official announcements');
  }
  if (mode === 'comparative' || /\b(vs|compare|better)\b/.test(lower)) {
    gaps.push('Gather standardized benchmarks and independent negative trade-offs for each option');
  }
  if (mode === 'academic' || mode === 'deep') {
    gaps.push('Check peer-reviewed/primary technical evidence and sample limitations');
    gaps.push('Cross-check contradicting findings across independent domains');
  }
  if (gaps.length === 0) {
    gaps.push('Confirm primary authoritative sources and identify potential consensus vs caveats');
  }
  return gaps;
}

export function generateSubQueries(query: string, mode: ResearchMode): string[] {
  const clean = query.trim();
  if (!clean) return [];
  if (mode === 'quick') return [clean];

  const hasDevanagari = /[\u0900-\u097F]/.test(clean);
  const queries = [clean];
  if (mode === 'comparative') {
    queries.push(`${clean} primary benchmarks and limitations`);
    queries.push(`${clean} independent criticism or trade-offs`);
  } else if (mode === 'academic') {
    queries.push(`${clean} peer-reviewed evidence and methodology`);
    queries.push(`${clean} limitations and conflicting studies`);
    queries.push(`${clean} meta-analysis consensus`);
  } else if (mode === 'news') {
    queries.push(`${clean} official primary announcement`);
    queries.push(`${clean} independent verification report`);
  } else if (mode === 'deep' || mode === 'technology') {
    queries.push(`${clean} official documentation primary source`);
    queries.push(`${clean} independent verification and risks`);
    queries.push(`${clean} 2025 2026 benchmarks architecture`);
  } else {
    queries.push(`${clean} primary sources and evidence`);
    queries.push(`${clean} limitations and caveats`);
  }

  if (hasDevanagari) {
    queries.push(`${clean} official source summary in English`);
  }

  return Array.from(new Set(queries)).slice(0, mode === 'deep' ? 5 : 4);
}

const HIGH_AUTHORITY_DOMAINS = [
  '.gov', '.edu', 'arxiv.org', 'nature.com', 'ieee.org', 'acm.org',
  'nseindia.com', 'bseindia.com', 'sebi.gov.in', 'rbi.org.in',
  'developer.android.com', 'kotlinlang.org', 'ai.google.dev',
  'github.com', 'w3.org', 'ietf.org', 'reuters.com', 'apnews.com',
];

function extractYearFromText(text: string): number | undefined {
  const matches = text.match(/\b(201[5-9]|202[0-6])\b/g);
  if (!matches || matches.length === 0) return undefined;
  return Math.max(...matches.map(Number));
}

export function evaluateResearchSources(
  rawSources: Array<{ title: string; url: string }>,
  currentYear = 2026
): ResearchSourceQuality[] {
  const byCanonicalUrl = new Map<string, { title: string; url: string; domain: string }>();
  for (const s of rawSources) {
    try {
      const parsed = new URL(s.url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      parsed.hash = '';
      const canonical = parsed.toString().replace(/\/$/, '');
      if (!byCanonicalUrl.has(canonical)) {
        byCanonicalUrl.set(canonical, {
          title: s.title || parsed.hostname,
          url: s.url,
          domain: parsed.hostname.replace(/^www\./, ''),
        });
      }
    } catch {
      // Skip malformed URLs
    }
  }

  const titleCounts = new Map<string, number>();
  for (const item of byCanonicalUrl.values()) {
    const key = item.title.toLowerCase().replace(/[^a-z0-9\s]/g, '').slice(0, 40);
    titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
  }

  const domainSeen = new Set<string>();
  const evaluated: ResearchSourceQuality[] = [];

  for (const item of byCanonicalUrl.values()) {
    const isPrimary = HIGH_AUTHORITY_DOMAINS.some((d) => item.domain.endsWith(d));
    const normTitle = item.title.toLowerCase().replace(/[^a-z0-9\s]/g, '').slice(0, 40);
    const echoCount = titleCounts.get(normTitle) ?? 1;
    const isDuplicateDomain = domainSeen.has(item.domain);
    domainSeen.add(item.domain);

    const publishedYear = extractYearFromText(`${item.title} ${item.url}`);
    const freshness: ResearchSourceQuality['freshness'] =
      publishedYear === undefined
        ? 'unknown'
        : publishedYear >= currentYear
          ? 'current'
          : publishedYear >= currentYear - 2
            ? 'recent'
            : 'historical';

    let authorityScore = isPrimary ? 90 : 65;
    if (echoCount > 1 && !isPrimary) authorityScore -= 20;
    if (isDuplicateDomain) authorityScore -= 5;
    if (freshness === 'current') authorityScore += 5;
    if (freshness === 'historical') authorityScore -= 8;

    const tier: ResearchSourceQuality['tier'] =
      echoCount > 1 && !isPrimary
        ? 'echo'
        : isPrimary
          ? 'primary'
          : authorityScore >= 65
            ? 'authoritative'
            : 'secondary';

    const notes =
      tier === 'echo'
        ? 'Similar headline across multiple outlets; verify original primary source.'
        : tier === 'primary'
          ? 'Primary or institutional domain.'
          : freshness === 'historical'
            ? `Older reference (${publishedYear}); verify if still current.`
            : 'Independent web domain.';

    evaluated.push({
      title: item.title,
      url: item.url,
      domain: item.domain,
      authorityScore: Math.max(10, Math.min(100, authorityScore)),
      tier,
      corroboratedBy: echoCount,
      publishedYear,
      freshness,
      notes,
    });
  }

  return evaluated.sort((a, b) => b.authorityScore - a.authorityScore).slice(0, 20);
}

export function detectConflictingResearchClaims(reportText: string): string[] {
  const lines = reportText
    .split(/\n+/)
    .map((l) => l.replace(/^[-*#\d.)\s]+/, '').trim())
    .filter((l) => l.length > 20);

  const conflicts: string[] = [];
  for (const line of lines) {
    if (
      /\b(however|in contrast|contradict|dispute|conflicting|whereas|on the other hand|disagree)\b/i.test(
        line
      )
    ) {
      conflicts.push(line.slice(0, 180));
    }
  }
  return Array.from(new Set(conflicts)).slice(0, 5);
}

export function checkResearchOutdated(
  query: string,
  history: ResearchRecord[],
  maxAgeDays = 14
): { outdatedMatch?: ResearchRecord; warning?: string } {
  const norm = query.trim().toLowerCase();
  if (!norm || history.length === 0) return {};

  const queryWords = new Set(norm.split(/\W+/).filter((w) => w.length >= 4));
  for (const rec of history) {
    const recWords = new Set(rec.query.toLowerCase().split(/\W+/).filter((w) => w.length >= 4));
    if (queryWords.size === 0 || recWords.size === 0) continue;
    let overlap = 0;
    for (const w of queryWords) {
      if (recWords.has(w)) overlap += 1;
    }
    const similarity = overlap / Math.max(queryWords.size, recWords.size);
    if (similarity >= 0.65) {
      const ageDays = (Date.now() - Date.parse(rec.createdAt)) / (1000 * 60 * 60 * 24);
      if (ageDays > maxAgeDays || /\b(latest|today|2026|current)\b/i.test(norm)) {
        return {
          outdatedMatch: rec,
          warning: `A prior brief for "${rec.query}" exists (${new Date(rec.createdAt).toLocaleDateString()}); refreshed with current sources.`,
        };
      }
    }
  }
  return {};
}
