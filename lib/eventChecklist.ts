import { addDays, differenceInCalendarDays } from "date-fns";
import { parseDateStr, toDateStr } from "./dates";
import { ChecklistTemplateWithItems, EventChecklistItemRow, EventChecklistProgress, EventRow, OpenChecklistRow } from "./types";

// Gathering types that get the checklist suggested (never applied silently).
export const SUGGESTED_TEMPLATE_BY_GATHERING_TYPE: Record<string, string> = {
  "+EVO YTH Big Day": "Big Event Prep",
  "Easter/XMAS": "Big Event Prep",
};

export interface ExpandedChecklistItem {
  item: string;
  weeks_before: number | null;
}

// Expands a template into per-event items. A repeated item (repeat_count > 1)
// becomes numbered rows ("— Week 1 of 4"); when it has a due offset, the first
// row is due that many weeks before the event and each later row one week
// later (a "before" series stops at the event day itself). A negative offset
// means AFTER the event (e.g. -1 = one week after, for post-event follow-up);
// repeated rows then step one further week later each.
export function expandTemplateItems(template: ChecklistTemplateWithItems): ExpandedChecklistItem[] {
  const out: ExpandedChecklistItem[] = [];
  for (const it of template.items) {
    const count = Math.max(1, it.repeat_count ?? 1);
    for (let i = 1; i <= count; i++) {
      out.push({
        item: count > 1 ? `${it.item} — Week ${i} of ${count}` : it.item,
        weeks_before:
          it.weeks_before == null
            ? null
            : it.weeks_before >= 0
              ? Math.max(0, it.weeks_before - (i - 1))
              : it.weeks_before - (i - 1),
      });
    }
  }
  return out;
}

// "Due 4 weeks before" / "Due 1 week after" wording for a signed offset.
export function describeOffset(weeksBefore: number): string {
  if (weeksBefore === 0) return "on the event day";
  const n = Math.abs(weeksBefore);
  return `${n} ${n === 1 ? "week" : "weeks"} ${weeksBefore > 0 ? "before" : "after"} the event`;
}

// Due date is always derived from the event's current date, so it follows an
// event that gets dragged to another day.
export function dueDate(eventDate: string, weeksBefore: number | null): string | null {
  if (weeksBefore == null) return null;
  return toDateStr(addDays(parseDateStr(eventDate), -7 * weeksBefore));
}

export function isOverdue(eventDate: string, weeksBefore: number | null, done: boolean, todayStr: string): boolean {
  if (done) return false;
  const due = dueDate(eventDate, weeksBefore);
  return due !== null && due < todayStr;
}

export function progressOf(items: Pick<EventChecklistItemRow, "done" | "weeks_before">[]): EventChecklistProgress {
  let done = 0;
  let openWeeksBefore: number | null = null;
  for (const it of items) {
    if (it.done) {
      done += 1;
    } else if (it.weeks_before != null && (openWeeksBefore === null || it.weeks_before > openWeeksBefore)) {
      openWeeksBefore = it.weeks_before;
    }
  }
  return { done, total: items.length, openWeeksBefore };
}

export function progressOverdue(progress: EventChecklistProgress, eventDate: string, todayStr: string): boolean {
  return progress.openWeeksBefore !== null && isOverdue(eventDate, progress.openWeeksBefore, false, todayStr);
}

export interface AttentionEvent {
  event: EventRow;
  worstItem: string;
  daysLate: number;
  moreCount: number; // other overdue items on the same event
}

// Events with at least one overdue item, most overdue first. Uses isOverdue,
// the same rule as the chip badge and the event dialog, so they never disagree.
export function computeAttention(rows: OpenChecklistRow[], todayStr: string): AttentionEvent[] {
  const today = parseDateStr(todayStr);
  const byEvent = new Map<string, { event: EventRow; late: { item: string; daysLate: number }[] }>();
  for (const row of rows) {
    if (!isOverdue(row.event.event_date, row.weeks_before, false, todayStr)) continue;
    const due = dueDate(row.event.event_date, row.weeks_before)!;
    const entry = byEvent.get(row.event.id) ?? { event: row.event, late: [] };
    entry.late.push({ item: row.item, daysLate: differenceInCalendarDays(today, parseDateStr(due)) });
    byEvent.set(row.event.id, entry);
  }
  const out: AttentionEvent[] = [];
  byEvent.forEach(({ event, late }) => {
    late.sort((a, b) => b.daysLate - a.daysLate);
    out.push({ event, worstItem: late[0].item, daysLate: late[0].daysLate, moreCount: late.length - 1 });
  });
  return out.sort((a, b) => b.daysLate - a.daysLate || a.event.event_date.localeCompare(b.event.event_date));
}

export function totalOverdueItems(rows: OpenChecklistRow[], todayStr: string): number {
  return rows.filter((r) => isOverdue(r.event.event_date, r.weeks_before, false, todayStr)).length;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DONE_BY_MAX = 60;

// Validates a tick/untick request (the one checklist write Viewers may make)
// and returns only the columns it is allowed to change. Throws on bad input.
export function buildTickUpdate(
  itemId: unknown,
  done: unknown,
  doneBy: unknown,
  now: Date = new Date()
): { id: string; patch: { done: boolean; done_at: string | null; done_by: string | null } } {
  if (typeof itemId !== "string" || !UUID_RE.test(itemId)) throw new Error("That checklist item couldn't be found.");
  if (typeof done !== "boolean") throw new Error("Couldn't update that item.");
  if (doneBy != null && (typeof doneBy !== "string" || doneBy.length > DONE_BY_MAX)) {
    throw new Error("That name is too long.");
  }
  const by = ((doneBy as string | null) ?? "").trim();
  return {
    id: itemId,
    patch: { done, done_at: done ? now.toISOString() : null, done_by: done ? by || null : null },
  };
}

// An events row read with its checklist items embedded (PostgREST resource
// embedding), as the calendar page does to get the badge roll-ups in one query.
export type EventWithChecklistItems = EventRow & {
  event_checklist_items?: Pick<EventChecklistItemRow, "done" | "weeks_before">[] | null;
};

// Splits embedded rows back into plain events (the embed is not part of EventRow
// and must not reach the client) plus the per-event roll-ups. Events with no
// items get no entry, same as getEventChecklistProgress.
export function splitChecklistEmbeds(rows: EventWithChecklistItems[]): {
  events: EventRow[];
  progress: Record<string, EventChecklistProgress>;
} {
  const events: EventRow[] = [];
  const progress: Record<string, EventChecklistProgress> = {};
  for (const row of rows) {
    const { event_checklist_items: items, ...event } = row;
    events.push(event);
    if (items && items.length > 0) progress[event.id] = progressOf(items);
  }
  return { events, progress };
}
