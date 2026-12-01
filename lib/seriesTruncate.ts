import { parseDateStr, toDateStr } from "./dates";
import { nthOccurrence } from "./recurrence";
import { occurrenceIndex } from "./seriesShift";
import { EventRow, ExceptionRow, OverrideRow } from "./types";

// "This and following events" delete: the series ends at the last natural
// occurrence before the clicked one, and the per-occurrence rows from the
// clicked date onward (which would otherwise be orphaned) go with it. Pure so
// the date logic is unit-tested without Supabase.

export type TruncatePlan =
  | { kind: "wholeSeries" } // the clicked occurrence is the first: nothing earlier to keep
  | {
      kind: "truncate";
      repeatUntil: string;
      overrideIds: string[];
      exceptionIds: string[];
    }
  | { kind: "error"; error: string };

/**
 * `originalDate` is the clicked occurrence's natural (anchor-derived) date, as
 * deleteOccurrence uses. An override that moved an earlier occurrence to a date
 * after the cutoff is kept: it is keyed by its own original_date, so it still
 * belongs to the part of the series that stays.
 */
export function planTruncateFollowing(
  event: Pick<EventRow, "event_date" | "recurring" | "repeat_until">,
  originalDate: string,
  overrides: Pick<OverrideRow, "id" | "original_date">[],
  exceptions: Pick<ExceptionRow, "id" | "original_date">[]
): TruncatePlan {
  if (event.recurring === "None") return { kind: "error", error: "This event does not repeat." };
  const n = occurrenceIndex(event.event_date, event.recurring, originalDate);
  if (n === null || (event.repeat_until && originalDate > event.repeat_until)) {
    return { kind: "error", error: "That date is no longer part of this series. Nothing was deleted. Reload and try again." };
  }
  if (n === 0) return { kind: "wholeSeries" };
  return {
    kind: "truncate",
    repeatUntil: toDateStr(nthOccurrence(parseDateStr(event.event_date), event.recurring, n - 1)),
    overrideIds: overrides.filter((o) => o.original_date >= originalDate).map((o) => o.id),
    exceptionIds: exceptions.filter((x) => x.original_date >= originalDate).map((x) => x.id),
  };
}
