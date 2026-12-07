import { GroundingSource, LanguageAnalysis } from '../engine/types';
import { ProviderOutput } from '../engine/routerResilience';

export interface LiveNewsItem {
  title: string;
  source: string;
  url: string;
  pubDate: string;
  publishedIso?: string;
  ageHours?: number;
  freshness: 'today' | 'this_week' | 'older' | 'unknown';
  corroboratedBy?: number;
}

export interface WikipediaHit {
  title: string;
  snippet: string;
  url: string;
}

export type TemporalQueryType = 'current_news' | 'historical' | 'future_outlook' | 'general';

export function classifyTemporalIntent(query: string): TemporalQueryType {
  const lower = query.toLowerCase();
  if (
    /\b(today|today's|latest|breaking|news|current|this week|right now|live update|taaza|aaj ki|samachar)\b/i.test(
      lower
    )
  ) {
    return 'current_news';
  }
  if (
    /\b(future|2030|2035|2040|2050|next decade|predict|forecast|upcoming|will humanity|future of|bhavishya)\b/i.test(
      lower
    )
  ) {
    return 'future_outlook';
  }
  if (
    /\b(history|historical|ancient|medieval|century|war|empire|independence|who invented|who discovered|origin of|itihas|kab hua)\b/i.test(
      lower
    )
  ) {
    return 'historical';
  }
  return 'general';
}

export function extractCleanSearchTopic(query: string): string {
  const cleaned = query
    .replace(/\b(what is|what are|tell me|give me|show me|please|today's|today|latest|breaking|current|news|in|about|the|of|updates?|headlines?|kya hai|aaj ki|taaza|samachar)\b/gi, ' ')
    .replace(/[?!.,'"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 3 ? cleaned : query.trim();
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseGoogleNewsRssXml(xml: string, referenceNowMs = Date.now()): LiveNewsItem[] {
  if (!xml || !xml.includes('<item>')) return [];
  const items: LiveNewsItem[] = [];
  const seenUrls = new Set<string>();
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);

  for (const match of itemMatches) {
    const block = match[1];
    const titleRaw = /<title>([\s\S]*?)<\/title>/i.exec(block)?.[1] ?? '';
    const linkRaw = /<link>([\s\S]*?)<\/link>/i.exec(block)?.[1] ?? '';
    const pubDateRaw = /<pubDate>([\s\S]*?)<\/pubDate>/i.exec(block)?.[1] ?? '';
    const sourceRaw = /<source[^>]*>([\s\S]*?)<\/source>/i.exec(block)?.[1] ?? '';

    const fullTitle = decodeXmlEntities(titleRaw);
    const url = decodeXmlEntities(linkRaw);
    const pubDate = decodeXmlEntities(pubDateRaw);
    let source = decodeXmlEntities(sourceRaw);

    if (!fullTitle || !url || !url.startsWith('http') || seenUrls.has(url)) continue;
    seenUrls.add(url);

    let title = fullTitle;
    const sepIdx = fullTitle.lastIndexOf(' - ');
    if (!source && sepIdx > 10) {
      source = fullTitle.slice(sepIdx + 3).trim();
      title = fullTitle.slice(0, sepIdx).trim();
    } else if (source && fullTitle.endsWith(` - ${source}`)) {
      title = fullTitle.slice(0, fullTitle.length - source.length - 3).trim();
    }

    const parsedMs = pubDate ? Date.parse(pubDate) : Number.NaN;
    let ageHours: number | undefined;
    let publishedIso: string | undefined;
    let freshness: LiveNewsItem['freshness'] = 'unknown';

    if (Number.isFinite(parsedMs)) {
      publishedIso = new Date(parsedMs).toISOString();
      ageHours = Math.max(0, Math.round(((referenceNowMs - parsedMs) / (1000 * 60 * 60)) * 10) / 10);
      if (ageHours <= 48) {
        freshness = 'today';
      } else if (ageHours <= 24 * 7) {
        freshness = 'this_week';
      } else {
        freshness = 'older';
      }
    }

    items.push({
      title,
      source: source || 'News Source',
      url,
      pubDate: pubDate || 'Date unavailable',
      publishedIso,
      ageHours,
      freshness,
    });
  }

  return items.sort((a, b) => (a.ageHours ?? 99999) - (b.ageHours ?? 99999));
}

export function groupCorroboratedNews(items: LiveNewsItem[]): LiveNewsItem[] {
  const tokenSets = items.map((item) => {
    const words = item.title
      .toLowerCase()
      .replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    return new Set(words);
  });

  return items.map((item, idx) => {
    let matches = 1;
    const s1 = tokenSets[idx];
    for (let j = 0; j < items.length; j += 1) {
      if (idx === j || items[j].source === item.source) continue;
      const s2 = tokenSets[j];
      let overlap = 0;
      for (const w of s1) {
        if (s2.has(w)) overlap += 1;
      }
      if (overlap >= 3) {
        matches += 1;
      }
    }
    return { ...item, corroboratedBy: matches };
  });
}

export async function fetchLiveNewsRss(
  query: string,
  languageCode: 'english' | 'hindi' | 'hinglish' = 'english'
): Promise<{ items: LiveNewsItem[]; searchTopic: string; error?: string }> {
  const searchTopic = extractCleanSearchTopic(query);
  const hl = languageCode === 'hindi' ? 'hi' : 'en-IN';
  const ceid = languageCode === 'hindi' ? 'IN:hi' : 'IN:en';
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(searchTopic)}&hl=${hl}&gl=IN&ceid=${ceid}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'OMEGAX-Research/1.0' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { items: [], searchTopic, error: `News feed HTTP ${res.status}` };
    }
    const xml = await res.text();
    const parsed = parseGoogleNewsRssXml(xml);
    return { items: groupCorroboratedNews(parsed).slice(0, 12), searchTopic };
  } catch (err) {
    return {
      items: [],
      searchTopic,
      error: err instanceof Error ? err.message : 'Unable to reach live news feed',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchWikipediaKnowledge(
  query: string
): Promise<{ hits: WikipediaHit[]; error?: string }> {
  const searchTopic = extractCleanSearchTopic(query);
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    searchTopic
  )}&utf8=&format=json&srlimit=4`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'OMEGAX-Knowledge/1.0' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { hits: [], error: `Wikipedia API HTTP ${res.status}` };
    }
    const data = (await res.json()) as {
      query?: { search?: Array<{ title: string; snippet: string }> };
    };
    const rawHits = data.query?.search ?? [];
    const hits: WikipediaHit[] = rawHits.map((h) => ({
      title: h.title,
      snippet: decodeXmlEntities(h.snippet),
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`,
    }));
    return { hits };
  } catch (err) {
    return {
      hits: [],
      error: err instanceof Error ? err.message : 'Unable to reach Wikipedia knowledge API',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function gatherPreInferenceWebContext(params: {
  query: string;
  language: LanguageAnalysis;
}): Promise<{
  contextText: string;
  sources: GroundingSource[];
  newsItems: LiveNewsItem[];
  wikiHits: WikipediaHit[];
  temporalType: TemporalQueryType;
}> {
  const temporalType = classifyTemporalIntent(params.query);
  const [newsRes, wikiRes] = await Promise.all([
    temporalType === 'current_news' || temporalType === 'future_outlook'
      ? fetchLiveNewsRss(params.query, params.language.language)
      : Promise.resolve({ items: [] as LiveNewsItem[], searchTopic: params.query }),
    temporalType === 'historical' || temporalType === 'general' || temporalType === 'future_outlook'
      ? fetchWikipediaKnowledge(params.query)
      : Promise.resolve({ hits: [] as WikipediaHit[] }),
  ]);

  const sources: GroundingSource[] = [];
  const blocks: string[] = [];

  if (newsRes.items.length > 0) {
    const currentItems = newsRes.items.filter((i) => i.freshness === 'today' || i.freshness === 'this_week');
    const olderItems = newsRes.items.filter((i) => i.freshness === 'older' || i.freshness === 'unknown');
    const formatLine = (i: LiveNewsItem) =>
      `- [${i.freshness.toUpperCase()}] ${i.title} — ${i.source} (${i.pubDate}${i.corroboratedBy && i.corroboratedBy > 1 ? `, corroborated by ${i.corroboratedBy} sources` : ''}) | ${i.url}`;

    if (currentItems.length > 0) {
      blocks.push(`Live Verified Recent News (${new Date().toISOString().slice(0, 10)}):\n${currentItems.slice(0, 6).map(formatLine).join('\n')}`);
    }
    if (olderItems.length > 0) {
      blocks.push(`Older Archived News (Distinguish from today's news):\n${olderItems.slice(0, 3).map(formatLine).join('\n')}`);
    }
    for (const item of newsRes.items.slice(0, 8)) {
      sources.push({ title: `${item.title} (${item.source})`, url: item.url });
    }
  }

  if (wikiRes.hits.length > 0) {
    blocks.push(
      `Verified Reference Summaries:\n${wikiRes.hits
        .map((h) => `- **${h.title}**: ${h.snippet} (${h.url})`)
        .join('\n')}`
    );
    for (const hit of wikiRes.hits.slice(0, 4)) {
      sources.push({ title: `${hit.title} — Wikipedia`, url: hit.url });
    }
  }

  return {
    contextText: blocks.join('\n\n'),
    sources,
    newsItems: newsRes.items,
    wikiHits: wikiRes.hits,
    temporalType,
  };
}

export async function runLiveWebResearchFallback(params: {
  query: string;
  language: LanguageAnalysis;
  cloudError?: string;
}): Promise<ProviderOutput> {
  const temporalType = classifyTemporalIntent(params.query);
  const [newsRes, wikiRes] = await Promise.all([
    fetchLiveNewsRss(params.query, params.language.language),
    fetchWikipediaKnowledge(params.query),
  ]);

  const sources: GroundingSource[] = [];
  const sections: string[] = [];
  const todayLabel = new Date().toUTCString();

  if (params.cloudError) {
    sections.push(
      `> Note: Cloud synthesis model reported an availability limit (${params.cloudError}). The findings below are compiled directly from live verified web feeds without fabrication.`
    );
  }

  if (temporalType === 'current_news' || newsRes.items.length > 0) {
    const todayItems = newsRes.items.filter((i) => i.freshness === 'today');
    const weekItems = newsRes.items.filter((i) => i.freshness === 'this_week');
    const olderItems = newsRes.items.filter((i) => i.freshness === 'older' || i.freshness === 'unknown');

    if (newsRes.items.length === 0) {
      sections.push(
        `### Live News Verification (${todayLabel})\nNo verified live RSS headlines were returned for "${newsRes.searchTopic}"${newsRes.error ? ` (${newsRes.error})` : ''}. To preserve factual integrity, OMEGAX does not fabricate news reports.`
      );
    } else {
      if (todayItems.length > 0) {
        sections.push(
          `### Current & Latest News (Verified within 48h as of ${todayLabel})\n${todayItems
            .map(
              (i) =>
                `- **${i.title}** — *${i.source}* · Published: \`${i.pubDate}\`${
                  i.corroboratedBy && i.corroboratedBy > 1
                    ? ` · Cross-checked across ${i.corroboratedBy} outlets`
                    : ''
                } · [Read Source](${i.url})`
            )
            .join('\n')}`
        );
      } else {
        sections.push(
          `### Current & Latest News Check (${todayLabel})\nNo verified articles published within the last 48 hours matched "${newsRes.searchTopic}". See verified recent/earlier coverage below.`
        );
      }

      if (weekItems.length > 0) {
        sections.push(
          `### This Week's Coverage (2–7 Days Ago)\n${weekItems
            .map(
              (i) =>
                `- **${i.title}** — *${i.source}* · Published: \`${i.pubDate}\`${
                  i.corroboratedBy && i.corroboratedBy > 1
                    ? ` · Cross-checked (${i.corroboratedBy} outlets)`
                    : ''
                } · [Read Source](${i.url})`
            )
            .join('\n')}`
        );
      }

      if (olderItems.length > 0) {
        sections.push(
          `### Older Background Coverage (>7 Days Ago — Not Today's News)\n${olderItems
            .slice(0, 4)
            .map(
              (i) =>
                `- **${i.title}** — *${i.source}* · Published: \`${i.pubDate}\` · [Read Source](${i.url})`
            )
            .join('\n')}`
        );
      }

      for (const item of newsRes.items.slice(0, 10)) {
        sources.push({ title: `${item.title} — ${item.source}`, url: item.url });
      }
    }
  }

  if (wikiRes.hits.length > 0) {
    sections.push(
      `### Verified Reference Context\n${wikiRes.hits
        .map((h) => `- **${h.title}**: ${h.snippet} · [Wikipedia](${h.url})`)
        .join('\n')}`
    );
    for (const h of wikiRes.hits) {
      sources.push({ title: `${h.title} — Wikipedia`, url: h.url });
    }
  }

  if (temporalType === 'future_outlook') {
    sections.push(
      `### Future Outlook & Uncertainty Boundary\nFuture events cannot be verified as settled facts. Verified baseline trends and recent announcements above provide grounded context, while outcomes remain subject to technological, economic, and policy variables.`
    );
  }

  if (sections.length === 0) {
    sections.push(
      `Unable to retrieve live web results for "${params.query}". Ensure outbound internet access or a billing-enabled GEMINI_API_KEY in Settings > Secrets.`
    );
  }

  const text = sections.join('\n\n');
  return {
    text,
    inputTokens: Math.ceil(params.query.length / 4),
    outputTokens: Math.ceil(text.length / 4),
    sources: sources.length > 0 ? sources : undefined,
  };
}
