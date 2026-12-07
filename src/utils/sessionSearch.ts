import { ChatSession } from '../engine/types';

export interface SessionSearchMatch {
  session: ChatSession;
  matchedInTitle: boolean;
  matchedSnippet?: string;
}

export function filterChatSessions(
  sessions: ChatSession[],
  rawQuery: string
): SessionSearchMatch[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return sessions.map((session) => ({ session, matchedInTitle: false }));
  }

  const tokens = query.split(/\s+/).filter(Boolean);
  const matches: SessionSearchMatch[] = [];

  for (const session of sessions) {
    const titleLower = session.title.toLowerCase();
    const titleHit = tokens.every((tok) => titleLower.includes(tok));

    let matchedSnippet: string | undefined;
    for (let i = session.messages.length - 1; i >= 0; i -= 1) {
      const content = session.messages[i].content;
      const lower = content.toLowerCase();
      if (tokens.every((tok) => lower.includes(tok))) {
        const firstIdx = lower.indexOf(tokens[0]);
        const start = Math.max(0, firstIdx - 28);
        const end = Math.min(content.length, firstIdx + 64);
        const prefix = start > 0 ? '...' : '';
        const suffix = end < content.length ? '...' : '';
        matchedSnippet = `${prefix}${content.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
        break;
      }
    }

    if (titleHit || matchedSnippet) {
      matches.push({
        session,
        matchedInTitle: titleHit,
        matchedSnippet: titleHit && !matchedSnippet ? undefined : matchedSnippet,
      });
    }
  }

  return matches;
}
