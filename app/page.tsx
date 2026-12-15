import { isSameMonth } from "date-fns";
import { getMonthGrid } from "@/lib/calendar";
import { getCalendarDataWithChecklists } from "@/lib/data";
import { expandEvents } from "@/lib/recurrence";
import { applyOverrides } from "@/lib/overrides";
import { computeSeasonSegments } from "@/lib/seasonBars";
import { Suspense } from "react";
import { headers } from "next/headers";
import { clampYearMonth, parseDateStr, toDateStr } from "@/lib/dates";
import CalendarBoard from "@/components/CalendarBoard";
import AttentionPillSlot from "@/components/AttentionPillSlot";
import CompareHeader from "@/components/CompareHeader";
import CompareBody, { CompareFallback, loadCompareMonth } from "@/components/CompareBody";
import { parseCompareParam } from "@/lib/compare";
import CategoryListView from "@/components/CategoryListView";
import NotesRail from "@/components/NotesRail";
import { GeneralNotesPanel, MonthNotesPanel, NotesPanelFallback } from "@/components/NotesPanels";

// This is a live, mutable calendar (drag-and-drop, add/edit/delete) — every
// render must hit Supabase fresh. Without this, Next.js's default fetch
// cache serves stale data for a previously-visited ?year=&month= URL even
// after a successful write (confirmed: DB updates, but a revisited/refreshed
// page kept rendering the pre-write state).
export const dynamic = "force-dynamic";

interface HomeProps {
  searchParams: { year?: string; month?: string; compare?: string | string[] };
}

export default async function Home({ searchParams }: HomeProps) {
  const { year, month } = clampYearMonth(searchParams.year, searchParams.month);
  // General / Month Notes are Editor-only: a Viewer neither sees the panels nor
  // receives the comment text. Fail safe: a missing header means no notes.
  const isEditor = (await headers()).get("x-evo-role") === "editor";

  const { monthStart, gridStart, gridEnd, weeks } = getMonthGrid(year, month);
  const gridStartStr = toDateStr(gridStart);
  const gridEndStr = toDateStr(gridEnd);
  const defaultAddDate = toDateStr(monthStart);

  // Side-by-side compare month (?compare=YYYY-MM); invalid values are ignored.
  // Its fetch starts now, alongside the main one, and only exists when asked for.
  const compare = parseCompareParam(searchParams.compare);
  const comparePromise = compare ? loadCompareMonth(compare.year, compare.month) : null;
  // Rejects are read (and shown) by CompareBody; this stops an unhandled rejection if the main fetch throws first.
  comparePromise?.catch(() => {});

  // One wave of parallel queries (events arrive with their checklist roll-ups).
  // The notes panels and the overdue pill read their own data inside <Suspense>
  // below, so they never hold the grid back.
  const { events, holidays, seasons, overrides, levels, exceptions, dayNotes, checklistProgress } =
    await getCalendarDataWithChecklists(gridStartStr, gridEndStr);
  const eventsById = new Map(events.map((e) => [e.id, e]));
  const exceptionsByEventId = new Map<string, Set<string>>();
  for (const exception of exceptions) {
    const set = exceptionsByEventId.get(exception.event_id) ?? new Set<string>();
    set.add(exception.original_date);
    exceptionsByEventId.set(exception.event_id, set);
  }
  const rawOccurrences = expandEvents(events, gridStart, gridEnd, exceptionsByEventId);
  const occurrences = applyOverrides(rawOccurrences, overrides, eventsById, gridStartStr, gridEndStr);
  const seasonSegmentsByWeek = computeSeasonSegments(seasons, weeks, gridStart, gridEnd);
  // CategoryListView isn't a grid — it has no muted "overflow" cells to fall
  // back on, so occurrences from adjacent months are dropped entirely here
  // rather than relying on a visual cue.
  const inMonthOccurrences = occurrences.filter((occ) =>
    isSameMonth(parseDateStr(occ.occurrenceDate), monthStart)
  );

  return (
    <main className={`${compare ? "max-w-[2400px]" : "max-w-[1600px]"} mx-auto px-4 py-4 sm:px-6 sm:py-5 print:max-w-none print:p-0`}>
      <div className={`grid grid-cols-1 ${isEditor ? (compare ? "lg:grid-cols-[232px_minmax(0,1fr)_232px] min-[1760px]:grid-cols-[44px_minmax(0,1fr)_44px] min-[1760px]:gap-3" : "lg:grid-cols-[232px_minmax(0,1fr)_232px]") : ""} gap-4 lg:gap-6 items-start print:block`}>
        {isEditor && (
        <div className="order-2 lg:order-1 print:hidden">
          <NotesRail label="General notes" side="left" compare={compare !== null}>
            <Suspense fallback={<NotesPanelFallback />}>
              <GeneralNotesPanel />
            </Suspense>
          </NotesRail>
        </div>
        )}
        <div className="order-1 lg:order-2 min-w-0">
          <CalendarBoard
            weeks={weeks}
            monthStart={monthStart}
            occurrences={occurrences}
            holidays={holidays}
            dayNotes={dayNotes}
            seasonSegmentsByWeek={seasonSegmentsByWeek}
            levels={levels}
            defaultAddDate={defaultAddDate}
            checklistProgress={checklistProgress}
            compareKey={compare?.key ?? null}
            compare={
              compare && comparePromise ? (
                <>
                  <CompareHeader mainYear={year} mainMonth={month} year={compare.year} month={compare.month} />
                  <Suspense key={compare.key} fallback={<CompareFallback />}>
                    <CompareBody data={comparePromise} />
                  </Suspense>
                </>
              ) : null
            }
            attention={
              <Suspense fallback={null}>
                <AttentionPillSlot />
              </Suspense>
            }
          />
          <div className="print:hidden">
            <CategoryListView occurrences={inMonthOccurrences} levels={levels} defaultAddDate={defaultAddDate} />
          </div>
        </div>
        {isEditor && (
        <div className="order-3 print:hidden">
          <NotesRail label="Month notes" side="right" compare={compare !== null}>
            <Suspense key={`${year}-${month}`} fallback={<NotesPanelFallback />}>
              <MonthNotesPanel year={year} month={month} />
            </Suspense>
          </NotesRail>
        </div>
        )}
      </div>
    </main>
  );
}
