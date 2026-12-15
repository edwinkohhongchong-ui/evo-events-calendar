import { getMonthGrid } from "@/lib/calendar";
import { getCalendarData } from "@/lib/data";
import { expandEvents } from "@/lib/recurrence";
import { applyOverrides } from "@/lib/overrides";
import { computeSeasonSegments } from "@/lib/seasonBars";
import { toDateStr } from "@/lib/dates";
import CompareGrid from "./CompareGrid";

// Same pipeline as the main grid in app/page.tsx (events, overrides,
// exceptions, holidays, seasons), minus everything the read-only pane never
// shows: checklists and day notes.
export async function loadCompareMonth(year: number, month: number) {
  const { monthStart, gridStart, gridEnd, weeks } = getMonthGrid(year, month);
  const gridStartStr = toDateStr(gridStart);
  const gridEndStr = toDateStr(gridEnd);
  const { events, holidays, seasons, overrides, exceptions } = await getCalendarData(gridStartStr, gridEndStr);
  const eventsById = new Map(events.map((e) => [e.id, e]));
  const exceptionsByEventId = new Map<string, Set<string>>();
  for (const exception of exceptions) {
    const set = exceptionsByEventId.get(exception.event_id) ?? new Set<string>();
    set.add(exception.original_date);
    exceptionsByEventId.set(exception.event_id, set);
  }
  const occurrences = applyOverrides(expandEvents(events, gridStart, gridEnd, exceptionsByEventId), overrides, eventsById, gridStartStr, gridEndStr);
  return { weeks, monthStart, occurrences, holidays, seasonSegmentsByWeek: computeSeasonSegments(seasons, weeks, gridStart, gridEnd) };
}

// Started by the page before it awaits the main grid's data, so both queries
// run in parallel, but it streams in its own <Suspense> and never holds the
// main grid back.
export default async function CompareBody({ data }: { data: ReturnType<typeof loadCompareMonth> }) {
  return <CompareGrid {...(await data)} />;
}

export function CompareFallback() {
  return (
    <div role="status" className="flex min-h-[320px] items-center justify-center rounded-card border border-line bg-surface text-body text-ink-2">
      Loading month…
    </div>
  );
}
