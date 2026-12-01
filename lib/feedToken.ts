import { FEEDS, FEED_IDS, type FeedId } from "./feedScopes";
import { safeEqual } from "./safeEqual";

// The calendar-feed token is pasted into a Vercel setting by hand, where a
// trailing newline/space or surrounding quotes are easy to save by accident
// and make every link fail as "Not found". Normalise before comparing.
export function normaliseFeedToken(raw: string | undefined | null): string {
  let t = (raw ?? "").trim();
  if (t.length >= 2) {
    const first = t[0];
    const last = t[t.length - 1];
    if ((first === '"' || first === "'") && first === last) t = t.slice(1, -1).trim();
  }
  return t;
}

export const MIN_FEED_TOKEN_LENGTH = 32;
// The all-events token (CALENDAR_FEED_TOKEN) existed before the group feeds and its
// length was never checked, so a lower floor keeps an existing subscription working.
// The four new group tokens (shared with outsiders) must be the full length.
export const MIN_ALL_FEED_TOKEN_LENGTH = 20;
const minLengthFor = (id: (typeof FEED_IDS)[number]) => (id === "all" ? MIN_ALL_FEED_TOKEN_LENGTH : MIN_FEED_TOKEN_LENGTH);

export type FeedTokenStatus = "ok" | "unset" | "too-short" | "duplicate";

export interface FeedTokenReport {
  // Env var names only, never values.
  problems: string[];
  status: Record<FeedId, FeedTokenStatus>;
}

// Reads every feed's token and decides which are usable. A token shared by two
// feeds is refused for all of them, so a TG token can never equal the all-events one.
export function checkFeedTokens(env: Record<string, string | undefined>): { tokens: Record<FeedId, string>; report: FeedTokenReport } {
  const tokens = {} as Record<FeedId, string>;
  const status = {} as Record<FeedId, FeedTokenStatus>;
  for (const id of FEED_IDS) {
    tokens[id] = normaliseFeedToken(env[FEEDS[id].envVar]);
    status[id] = !tokens[id] ? "unset" : tokens[id].length < minLengthFor(id) ? "too-short" : "ok";
  }
  const usable = FEED_IDS.filter((id) => status[id] === "ok");
  for (const a of usable) {
    for (const b of usable) {
      if (a !== b && safeEqual(tokens[a], tokens[b])) status[a] = "duplicate";
    }
  }
  const problems = FEED_IDS.filter((id) => status[id] === "too-short" || status[id] === "duplicate").map(
    (id) => `${FEEDS[id].envVar} is ${status[id] === "duplicate" ? "identical to another feed's token (feed disabled)" : `shorter than ${minLengthFor(id)} characters (feed disabled)`}`
  );
  return { tokens, report: { problems, status } };
}

// Compares against every token (no early exit) so timing doesn't reveal which
// feed matched. Null for any unknown, unset, short or duplicated token.
export function resolveFeed(supplied: string, env: Record<string, string | undefined>): { feed: FeedId | null; report: FeedTokenReport } {
  const { tokens, report } = checkFeedTokens(env);
  let feed: FeedId | null = null;
  for (const id of FEED_IDS) {
    const same = safeEqual(supplied, tokens[id]);
    if (same && report.status[id] === "ok") feed = id;
  }
  return { feed, report };
}
