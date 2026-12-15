"use client";

import { useMemo } from "react";
import { isSameMonth } from "date-fns";
import SeasonBarRow from "./SeasonBarRow";
import EventCardContent from "./EventCardContent";
import HolidayBadge from "./HolidayBadge";
import { useEventPreview } from "./EventPreviewCard";
import { buildDayIndex, type DayData } from "@/lib/dayIndex";
import { computeEventBarSegments, type EventBarSegment } from "@/lib/eventBars";
import { barStyle } from "@/lib/colorStyle";
import { toDateStr, todayStr } from "@/lib/dates";
import { isPublicHoliday } from "@/lib/publicHoliday";
import { occurrenceKey } from "@/lib/occurrenceKey";
import { useEventFilter } from "@/lib/eventFilterContext";
import { useLevelColor } from "@/lib/levelColorContext";
import { EventSearchContext, type EventSearchValue } from "@/lib/eventSearchContext";
import { EventChecklistProvider } from "@/lib/eventChecklistContext";
import type { SeasonSegment } from "@/lib/seasonBars";
import type { EventOccurrence, HolidayRow } from "@/lib/types";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// The compare pane is a different month from the one the main board searches,
// so the board's search highlighting and checklist badges must not leak in.
const NO_SEARCH: EventSearchValue = { query: "", setQuery: () => {}, active: false, matchedIds: new Set(), matchCount: 0 };
const NO_CHECKLISTS = {};
const NOOP = () => {};

interface CompareGridProps {
  weeks: Date[][];
  monthStart: Date;
  occurrences: EventOccurrence[];
  holidays: HolidayRow[];
  seasonSegmentsByWeek: SeasonSegment[][];
}

// Read-only month grid for the compare pane: same cell look as the main board
// (holiday badges, season bars, level-coloured chips) but no drag-and-drop, no
// click-to-add and no editing. Hovering a chip shows the usual details card.
export default function CompareGrid({ weeks, monthStart, occurrences, holidays, seasonSegmentsByWeek }: CompareGridProps) {
  const { isVisible } = useEventFilter();
  const visible = useMemo(() => occurrences.filter((occ) => isVisible(occ.event.level)), [occurrences, isVisible]);
  const dayIndex = useMemo(() => buildDayIndex(weeks.flat(), visible, holidays, monthStart), [weeks, visible, holidays, monthStart]);
  const gridStart = weeks[0][0];
  const gridEnd = weeks[weeks.length - 1][6];
  const barsByWeek = useMemo(() => computeEventBarSegments(visible, weeks, gridStart, gridEnd), [visible, weeks, gridStart, gridEnd]);
  const today = todayStr();

  return (
    <EventSearchContext.Provider value={NO_SEARCH}>
      <EventChecklistProvider progress={NO_CHECKLISTS}>
        <div className="border border-line bg-surface rounded-card [overflow:clip]">
          <div className="grid grid-cols-7 border-b border-line bg-surface text-micro font-medium text-ink-2">
            {WEEKDAY_LABELS.map((label, i) => (
              <div key={label} className={["py-1 text-center", i === 6 ? "bg-gold-50 text-ink" : ""].join(" ")}>
                {label}
              </div>
            ))}
          </div>
          {weeks.map((week, weekIdx) => (
            <div key={weekIdx}>
              <SeasonBarRow segments={seasonSegmentsByWeek[weekIdx] ?? []} onSeasonClick={NOOP} />
              {(barsByWeek[weekIdx]?.length ?? 0) > 0 && (
                <div className="grid grid-cols-7" style={{ gridAutoRows: "20px" }}>
                  {barsByWeek[weekIdx].map((segment) => (
                    <CompareBar key={`${segment.occurrence.event.id}-${segment.occurrence.originalDate}-w${segment.weekIndex}`} segment={segment} />
                  ))}
                </div>
              )}
              <div className="grid grid-cols-7">
                {week.map((day) => {
                  const dateStr = toDateStr(day);
                  return (
                    <CompareDay
                      key={dateStr}
                      day={day}
                      isCurrentMonth={isSameMonth(day, monthStart)}
                      isToday={dateStr === today}
                      dayData={dayIndex.get(dateStr)}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </EventChecklistProvider>
    </EventSearchContext.Provider>
  );
}

function CompareDay({ day, isCurrentMonth, isToday, dayData }: { day: Date; isCurrentMonth: boolean; isToday: boolean; dayData: DayData | undefined }) {
  const isSunday = day.getDay() === 0;
  const isPublic = (dayData?.holidays ?? []).some(isPublicHoliday);
  const occurrences = dayData?.occurrences ?? [];
  return (
    <div
      data-date={toDateStr(day)}
      className={[
        "min-h-[112px] border-b border-r border-line [&:nth-child(7n)]:border-r-0 p-1 flex flex-col gap-1 min-w-0",
        !isCurrentMonth ? "bg-canvas" : isSunday ? "bg-gold-50" : isPublic ? "bg-navy-50" : "bg-surface",
        isPublic ? (isCurrentMonth ? "shadow-[inset_0_3px_0_0_#1F2A44]" : "shadow-[inset_0_3px_0_0_rgba(31,42,68,0.3)]") : "",
      ].join(" ")}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5">
        <span
          aria-label={isToday ? `${day.getDate()} (today)` : undefined}
          className={[
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-chip leading-none",
            isToday ? "bg-navy font-bold text-white ring-2 ring-gold ring-offset-1 ring-offset-surface" : isCurrentMonth ? "font-medium text-navy" : "font-normal text-ink-3/60",
          ].join(" ")}
        >
          {day.getDate()}
        </span>
        {dayData?.holidays.map((holiday) => (
          <HolidayBadge key={holiday.id} holiday={holiday} muted={!isCurrentMonth} wrap />
        ))}
      </div>
      {occurrences.length > 0 && (
        <div className="flex flex-col gap-0.5">
          {occurrences.map((occ) => (
            <CompareChip key={occurrenceKey(occ)} occurrence={occ} />
          ))}
        </div>
      )}
    </div>
  );
}

function CompareChip({ occurrence }: { occurrence: EventOccurrence }) {
  const { bind, card } = useEventPreview(occurrence);
  return (
    <div data-compare-event {...bind} tabIndex={0} className="rounded-chip focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy">
      <EventCardContent occurrence={occurrence} wrapName />
      {card}
    </div>
  );
}

function CompareBar({ segment }: { segment: EventBarSegment }) {
  const bar = barStyle(useLevelColor(segment.occurrence.event.level));
  const { bind, card } = useEventPreview(segment.occurrence);
  const { event } = segment.occurrence;
  return (
    <div
      {...bind}
      tabIndex={0}
      aria-label={event.name}
      className={[
        "truncate border px-1.5 text-chip font-medium leading-[20px]",
        bar.className,
        segment.isSpanStart ? "rounded-l-full" : "border-l-0",
        segment.isSpanEnd ? "rounded-r-full" : "border-r-0",
      ].join(" ")}
      style={{ ...bar.style, gridColumn: `${segment.startCol + 1} / ${segment.endCol + 2}`, gridRow: segment.laneIndex + 1 }}
    >
      {segment.isSpanStart || segment.startCol === 0 ? event.name : " "}
      {card}
    </div>
  );
}
