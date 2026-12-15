// Per-date preacher and Gathering Type for a repeating Gathering
// (event_overrides.preacher_name / gathering_type, migration 033). Pure helpers, no Supabase, shared by the actions, the
// override merge and the UI.
//
// gathering_type: null inherits the series' type; a type applies to that date.
// preacher_name has three states on an override row:
//   null  -> inherit the series' preacher (no deviation on this date)
//   ""    -> this date deliberately has no preacher
//   "Bob" -> this date's preacher
import type { EventRow, GatheringType } from "./types";
import { GATHERING_TYPES } from "./constants";
import { parseDateStr } from "./dates";
import { expandEvent } from "./recurrence";

export const PREACHER_MIGRATION_HINT =
  "Per-date preachers aren't switched on yet. Please tell Edwin to run migration 033.";

// "Gathering with Edwin Koh", or the Gathering Type alone when there is no
// preacher. The name stored on the event is only auto-built while nobody has
// typed into Name directly.
export function autoGatheringName(type: GatheringType, preacher: string | null | undefined): string {
  const p = (preacher ?? "").trim();
  return p ? `${type} with ${p}` : type;
}

// The preacher an occurrence shows: the override wins (including "" = none),
// null/undefined inherits the series.
export function effectivePreacher(eventPreacher: string | null, overridePreacher: string | null | undefined): string | null {
  if (overridePreacher == null) return eventPreacher;
  return overridePreacher.trim() || null;
}

export interface GatheringOverrideFields {
  preacher_name?: string | null;
  gathering_type?: GatheringType | null;
}

// True when the row carries a preacher/type deviation (so it must not be
// deleted just because date, time and span are back to natural).
export function hasGatheringOverride(row: GatheringOverrideFields | null | undefined): boolean {
  return row?.preacher_name != null || row?.gathering_type != null;
}

// The event as one occurrence should display it. Returns `event` untouched
// when the override has no preacher/type. When the stored name is the
// auto-built "<type> with <preacher>" one, it is rebuilt for the effective
// type and preacher so a card never reads "Gathering with Alice" above a
// preacher of Bob; a hand-typed name is left alone.
export function withOccurrenceGathering(event: EventRow, override: GatheringOverrideFields | null | undefined): EventRow {
  if (!hasGatheringOverride(override)) return event;
  const preacher = effectivePreacher(event.preacher_name, override!.preacher_name);
  const type = override!.gathering_type ?? event.gathering_type;
  const wasAuto = event.gathering_type != null && event.name === autoGatheringName(event.gathering_type, event.preacher_name);
  return {
    ...event,
    preacher_name: preacher,
    gathering_type: type,
    name: wasAuto && type != null ? autoGatheringName(type, preacher) : event.name,
  };
}

// Server-side guard for setOccurrenceGathering: the date must be one the
// stored series really generates and not one already pulled out of it by an
// "only this event" edit/delete. Date-only expansion, so a span override
// doesn't matter.
export function isSeriesOccurrenceDate(series: EventRow, date: string, exceptionDates: Set<string>): boolean {
  if (exceptionDates.has(date)) return false;
  const d = parseDateStr(date);
  return expandEvent(series, d, d, exceptionDates).some((o) => o.originalDate === date);
}

export function isGatheringType(v: unknown): v is GatheringType {
  return typeof v === "string" && (GATHERING_TYPES as readonly string[]).includes(v);
}

export type GatheringOverridePlan =
  | { kind: "none" }
  | { kind: "delete" }
  | { kind: "update"; preacher_name: string | null; gathering_type: GatheringType | null }
  | { kind: "insert"; preacher_name: string | null; gathering_type: GatheringType | null };

interface ExistingOverride {
  new_date: string;
  original_date: string;
  new_time: string | null;
  new_end_date: string | null;
}

const squash = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();

// Decides what to write when an editor sets one date's preacher and type.
// A value equal to the series' own is stored as null (inherit), so the date
// keeps following later changes to the series; the row is then removed when
// it carries no other date/time/span deviation.
export function planGatheringOverride(
  existing: ExistingOverride | null,
  series: { preacher_name: string | null; gathering_type: GatheringType | null },
  typed: { preacher: string | null | undefined; type: GatheringType | null | undefined }
): GatheringOverridePlan {
  const wanted = squash(typed.preacher);
  const preacherSame = wanted === squash(series.preacher_name);
  const typeSame = typed.type == null || typed.type === series.gathering_type;
  if (preacherSame && typeSame) {
    if (!existing) return { kind: "none" };
    const otherDeviation =
      existing.new_date !== existing.original_date || existing.new_time != null || existing.new_end_date != null;
    return otherDeviation ? { kind: "update", preacher_name: null, gathering_type: null } : { kind: "delete" };
  }
  const fields = { preacher_name: preacherSame ? null : wanted, gathering_type: typeSame ? null : typed.type! };
  return existing ? { kind: "update", ...fields } : { kind: "insert", ...fields };
}
