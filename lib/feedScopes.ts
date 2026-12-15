import type { EventRow } from "./types";
import type { IcsOptions } from "./icsExport";

export type FeedId = "all" | "adults" | "uni" | "poly" | "youth";
export const FEED_IDS: FeedId[] = ["all", "adults", "uni", "poly", "youth"];

type Group = Exclude<FeedId, "all">;

interface FeedDef {
  envVar: string;
  calName: string;
  // The event's own category names that belong to this group, besides the
  // shared Churchwide and Gathering categories.
  // Exact normalised names only (never substring matching), so "Youth Camp for
  // Adults" can't slip into the Youth feed. Add a name here if Editors rename a
  // category; an unlisted name is simply left out of the TG feeds.
  aliases: string[];
}

const group = (name: string): string[] => [name, `${name} tg`, `tg ${name}`];

export const FEEDS: Record<FeedId, FeedDef> = {
  all: { envVar: "CALENDAR_FEED_TOKEN", calName: "TEAMTEVO", aliases: [] },
  adults: { envVar: "CALENDAR_FEED_TOKEN_ADULTS", calName: "TEVO Adults", aliases: group("adults") },
  uni: { envVar: "CALENDAR_FEED_TOKEN_UNI", calName: "TEVO Uni", aliases: group("uni") },
  poly: { envVar: "CALENDAR_FEED_TOKEN_POLY", calName: "TEVO Poly", aliases: group("poly") },
  youth: { envVar: "CALENDAR_FEED_TOKEN_YOUTH", calName: "TEVO Youth", aliases: group("youth") },
};

const PASTORAL_FLAG: Record<Group, "pastoral_adults" | "pastoral_uni" | "pastoral_poly" | "pastoral_youth"> = {
  adults: "pastoral_adults",
  uni: "pastoral_uni",
  poly: "pastoral_poly",
  youth: "pastoral_youth",
};

const normaliseCategory = (name: string | null | undefined): string => (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");

// The generic "TG" category (migration 016) doesn't say which group; the
// event's Pastoral Focus ticks do.
const GENERIC_TG = "tg";

// Categories every TG feed carries (Edwin's call: Gathering is included).
const SHARED = ["churchwide", "gathering"];

/** Category name alone: Churchwide, Gathering or one of the group's own names. "all" takes everything. */
export function feedIncludesCategory(feed: FeedId, categoryName: string | null | undefined): boolean {
  if (feed === "all") return true;
  const n = normaliseCategory(categoryName);
  return SHARED.includes(n) || FEEDS[feed].aliases.includes(n);
}

/** Whether the event belongs in the feed. Unknown/empty categories only reach "all". */
export function feedIncludesEvent(
  feed: FeedId,
  event: Pick<EventRow, "level" | "pastoral_adults" | "pastoral_uni" | "pastoral_poly" | "pastoral_youth">
): boolean {
  if (feedIncludesCategory(feed, event.level)) return true;
  return feed !== "all" && normaliseCategory(event.level) === GENERIC_TG && event[PASTORAL_FLAG[feed]] === true;
}

type FeedProbe = Pick<EventRow, "level" | "pastoral_adults" | "pastoral_uni" | "pastoral_poly" | "pastoral_youth">;

/** A generic "TG" event with no group ticked appears in none of the group feeds (only the internal "all" one). */
export function isTgWithoutGroup(event: FeedProbe): boolean {
  return (
    normaliseCategory(event.level) === GENERIC_TG &&
    !event.pastoral_adults &&
    !event.pastoral_uni &&
    !event.pastoral_poly &&
    !event.pastoral_youth
  );
}

/** Whether at least one group (TG) calendar carries the event, so its title and location can be seen outside the team. */
export function reachesGroupCalendars(event: FeedProbe): boolean {
  return (["adults", "uni", "poly", "youth"] as const).some((f) => feedIncludesEvent(f, event));
}

/** The TG feeds are shared with outsiders; "all" is internal. */
export function feedIcsOptions(feed: FeedId): IcsOptions {
  const { calName } = FEEDS[feed];
  const isAll = feed === "all";
  return {
    calName,
    prodId: `-//+EVO Events Calendar//${calName}//EN`,
    // "all" keeps the original UID domain so an existing subscription's events don't duplicate.
    uidDomain: isAll ? "evo-events-calendar" : `evo-events-calendar-${feed}`,
    relCalId: `evo-events-calendar-${feed}`,
    publicView: !isAll,
  };
}
