"use client";

import { useCallback, useMemo, useState, useRef, useTransition, useEffect, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { startOfMonth, endOfMonth } from "date-fns";
import { toDateStr, todayStr, formatDateDisplay, seasonAddStart } from "@/lib/dates";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  DragStartEvent,
  DragEndEvent,
} from "@dnd-kit/core";
import CalendarHeader from "./CalendarHeader";
import CalendarGrid from "./CalendarGrid";
import MonthAgenda from "./MonthAgenda";
import EventCardContent from "./EventCardContent";
import EventModal from "./EventModal";
import DragScopeModal from "./DragScopeModal";
import QuickAddPopover, { type QuickAddDraft } from "./QuickAddPopover";
import HolidayModal from "./HolidayModal";
import SeasonModal from "./SeasonModal";
import ErrorBanner from "./ErrorBanner";
import InfoNotice from "./InfoNotice";
import { compareHref, defaultCompareKey, withCompare } from "@/lib/compare";
import { handoffToModalInitial } from "@/lib/quickAdd";
import { buildDayIndex } from "@/lib/dayIndex";
import { occurrenceKey } from "@/lib/occurrenceKey";
import { withOptimisticMove } from "@/lib/optimisticMove";
import { withoutDeleted } from "@/lib/eventDelete";
import { useOptimisticDelete } from "@/lib/useOptimisticDelete";
import { moveOccurrence, extendOccurrenceSpan, moveOccurrenceStart, shiftSeries } from "@/lib/actions";
import { dragDelta, needsDragScopePrompt, shiftDate } from "@/lib/seriesShift";
import { eventLockToken, isEventConflict, rememberEventToken } from "@/lib/eventConflict";
import { unwrap } from "@/lib/actionResult";
import { SeasonSegment } from "@/lib/seasonBars";
import { computeEventBarSegments } from "@/lib/eventBars";
import { resolveLevelColor } from "@/lib/levelColor";
import { LevelColorProvider } from "@/lib/levelColorContext";
import { EventChecklistProvider } from "@/lib/eventChecklistContext";
import { useEventFilter } from "@/lib/eventFilterContext";
import { EventSearchContext, type EventSearchValue } from "@/lib/eventSearchContext";
import { matchesEventQuery, parseSearchQuery } from "@/lib/eventSearch";
import { useUndo } from "@/lib/undo/UndoProvider";
import { useIsEditor } from "@/lib/roleContext";
import FocusHighlighter from "./FocusHighlighter";
import PrintFit from "./PrintFit";
import { DayNoteRow, EventChecklistProgress, EventOccurrence, EventRow, HolidayRow, LevelRow, SeasonRow } from "@/lib/types";
import { OpenEventContext } from "@/lib/openEventContext";

interface CalendarBoardProps {
  weeks: Date[][];
  monthStart: Date;
  occurrences: EventOccurrence[];
  holidays: HolidayRow[];
  dayNotes: DayNoteRow[];
  seasonSegmentsByWeek: SeasonSegment[][];
  levels: LevelRow[];
  defaultAddDate: string;
  checklistProgress: Record<string, EventChecklistProgress>;
  attention?: ReactNode;
  // Open compare month ("YYYY-MM") and its server-rendered pane, or null when closed.
  compareKey: string | null;
  compare: ReactNode;
}

type ModalState =
  | { type: "closed" }
  | { type: "add"; date: string; draft?: QuickAddDraft } // draft: handed over from the quick-add popover
  | { type: "edit"; occurrence: EventOccurrence }
  | { type: "editEvent"; event: EventRow }; // opened from the overdue pill: the event may be in another month

type HolidayModalState = { type: "closed" } | { type: "edit"; holiday: HolidayRow };
type SeasonModalState = { type: "closed" } | { type: "add"; date: string } | { type: "edit"; season: SeasonRow };

export default function CalendarBoard({
  weeks,
  monthStart,
  occurrences,
  holidays,
  dayNotes,
  seasonSegmentsByWeek,
  levels,
  defaultAddDate,
  checklistProgress,
  attention,
  compareKey,
  compare,
}: CalendarBoardProps) {
  const router = useRouter();
  const { isVisible } = useEventFilter();
  const { record } = useUndo();
  const isEditor = useIsEditor();
  const colorMap = useMemo(
    () => Object.fromEntries(levels.map((l) => [l.name, resolveLevelColor(l)])),
    [levels]
  );
  const [isPending, startTransition] = useTransition();
  // Month changes (arrows, picker, ←/→, Today). Separate from isPending above,
  // which gates clearing the optimistic drag patches. The old month stays on
  // screen, dimmed, until the next one arrives.
  const [navPending, startNavTransition] = useTransition();
  // Main-month navigation keeps an open compare pane on its own month.
  const navigate = useCallback((href: string) => startNavTransition(() => router.push(withCompare(href, compareKey))), [router, compareKey]);
  // Keyed by occurrence so several gestures can be in flight at once (drag
  // two events quickly and both stay put instead of the first snapping back).
  const [optimisticMove, setOptimisticMove] = useState<Record<string, string>>({});
  const [optimisticResize, setOptimisticResize] = useState<Record<string, string>>({});
  const [optimisticStart, setOptimisticStart] = useState<Record<string, string>>({});
  // Whole-series drags in flight: event id -> days shifted so far.
  const [optimisticSeries, setOptimisticSeries] = useState<Record<string, number>>({});
  // A recurring occurrence dropped on another day, waiting for "only this / all".
  const [pendingDrag, setPendingDrag] = useState<{ occurrence: EventOccurrence; targetDate: string } | null>(null);
  const setKey = (set: typeof setOptimisticMove, key: string, value: string) =>
    set((prev) => ({ ...prev, [key]: value }));
  const dropKey = (set: typeof setOptimisticMove, key: string) =>
    set((prev) => {
      const rest = { ...prev };
      delete rest[key];
      return rest;
    });
  const [error, setError] = useState<string | null>(null);
  const { hidden: deletedHidden, requestDelete, error: deleteError, dismissError: dismissDeleteError } = useOptimisticDelete();
  const [notice, setNotice] = useState<string | null>(null);
  // Bounced here from an Editor-only page by middleware: say so once, then tidy the URL.
  const searchParams = useSearchParams();
  const toggleCompare = useCallback(() => {
    router.push(
      compareHref(searchParams.toString(), compareKey ? null : defaultCompareKey(monthStart.getFullYear(), monthStart.getMonth() + 1)),
      { scroll: false }
    );
    // Opening with the stacked layout (below 1760px) puts the pane under the whole grid, off screen; bring it into view.
    if (!compareKey && !window.matchMedia("(min-width: 1760px)").matches) setScrollToCompare(true);
  }, [router, searchParams, compareKey, monthStart]);
  const [scrollToCompare, setScrollToCompare] = useState(false);
  useEffect(() => {
    if (!scrollToCompare || !compareKey) return;
    const pane = document.querySelector<HTMLElement>("[data-compare-pane]");
    if (!pane) return;
    setScrollToCompare(false);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pane.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [scrollToCompare, compareKey]);
  const editorsOnlyHint = searchParams.get("notice") === "editors-only";
  useEffect(() => {
    if (!editorsOnlyHint) return;
    setNotice("That page is for Editors.");
    const params = new URLSearchParams(searchParams.toString());
    params.delete("notice");
    const qs = params.toString();
    router.replace(qs ? `/?${qs}` : "/");
  }, [editorsOnlyHint, searchParams, router]);
  const quickAddDateRef = useRef<string | null>(null);
  // QuickAddPopover closes itself on any outside pointerdown, which would close
  // and reopen it (losing typed text) when the same day is clicked again. This
  // listener is registered at mount, so it runs before the popover's own and
  // flags a pointerdown on the open day's cell (not on a control inside it) so
  // the resulting close is ignored.
  const ignoreCloseRef = useRef(false);
  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      const open = quickAddDateRef.current;
      if (!open) return;
      const target = e.target as Element | null;
      if (target?.closest("button, a, [role='button']")) return;
      if (target?.closest<HTMLElement>("[data-date]")?.dataset.date !== open) return;
      ignoreCloseRef.current = true;
      setTimeout(() => {
        ignoreCloseRef.current = false;
      }, 0);
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, []);
  const [modal, setModal] = useState<ModalState>({ type: "closed" });
  const [quickAdd, setQuickAdd] = useState<{ date: string; anchor: HTMLElement | null } | null>(null);
  const [holidayModal, setHolidayModal] = useState<HolidayModalState>({ type: "closed" });
  const [seasonModal, setSeasonModal] = useState<SeasonModalState>({ type: "closed" });
  const [activeOcc, setActiveOcc] = useState<EventOccurrence | null>(null);

  // Suppresses the "ghost click" that browsers fire on the drop target right
  // after a real drag ends, which would otherwise pop open the add/edit modal
  // immediately after moving a card.
  const isDraggingRef = useRef(false);

  // Once the post-move router.refresh() lands (isPending flips back to
  // false), the server-provided `occurrences` prop already reflects the
  // move, so the local optimistic patch is no longer needed.
  // A refresh from an earlier gesture finishing must not wipe the optimistic
  // patch of a later gesture whose server call is still in flight (the card
  // would snap back, then reappear) — so only clear when none is in flight.
  const inFlightRef = useRef(0);
  // Lock tokens returned by this user's own just-completed writes, so a second
  // drag of the same event before the refresh lands doesn't conflict with the
  // first. Cleared with the optimistic patches, once fresh props are in.
  const freshTokensRef = useRef(new Map<string, string>());
  useEffect(() => {
    if (!isPending && inFlightRef.current === 0) {
      freshTokensRef.current.clear();
      setOptimisticMove({});
      setOptimisticResize({});
      setOptimisticStart({});
      setOptimisticSeries({});
    }
  }, [isPending]);

  const displayOccurrences = useMemo(() => {
    let next = withoutDeleted(occurrences, deletedHidden);
    if (Object.keys(optimisticSeries).length > 0) {
      next = next.map((occ) => {
        const delta = optimisticSeries[occ.event.id];
        return delta ? withOptimisticMove(occ, shiftDate(occ.occurrenceDate, delta)) : occ;
      });
    }
    if (Object.keys(optimisticMove).length > 0) {
      next = next.map((occ) => {
        const d = optimisticMove[occurrenceKey(occ)];
        return d ? withOptimisticMove(occ, d) : occ;
      });
    }
    if (Object.keys(optimisticResize).length > 0) {
      next = next.map((occ) => {
        const d = optimisticResize[occurrenceKey(occ)];
        return d ? { ...occ, spanEndDate: d } : occ;
      });
    }
    if (Object.keys(optimisticStart).length > 0) {
      next = next.map((occ) => {
        const d = optimisticStart[occurrenceKey(occ)];
        return d ? { ...occ, occurrenceDate: d } : occ;
      });
    }
    return next.filter((occ) => isVisible(occ.event.level));
  }, [occurrences, deletedHidden, optimisticSeries, optimisticMove, optimisticResize, optimisticStart, isVisible]);

  // Search dims non-matching chips (CalendarGrid/EventBarRow/EventCardContent
  // read this context) rather than removing them, so dates keep their context.
  const [searchQuery, setSearchQuery] = useState("");
  const search = useMemo<EventSearchValue>(() => {
    const active = parseSearchQuery(searchQuery).length > 0;
    const matchedIds = new Set<string>();
    let matchCount = 0;
    if (active) {
      const monthFirst = toDateStr(startOfMonth(monthStart));
      const monthLast = toDateStr(endOfMonth(monthStart));
      for (const occ of displayOccurrences) {
        if (!matchesEventQuery(occ.event, searchQuery)) continue;
        matchedIds.add(occ.event.id);
        if (occ.spanEndDate >= monthFirst && occ.occurrenceDate <= monthLast) matchCount++;
      }
    }
    return { query: searchQuery, setQuery: setSearchQuery, active, matchedIds, matchCount };
  }, [searchQuery, displayOccurrences, monthStart]);

  const dayIndex = useMemo(
    () => buildDayIndex(weeks.flat(), displayOccurrences, holidays, monthStart, dayNotes),
    [weeks, displayOccurrences, holidays, monthStart, dayNotes]
  );

  const gridStart = weeks[0][0];
  const gridEnd = weeks[weeks.length - 1][6];
  const eventSegmentsByWeek = useMemo(
    () => computeEventBarSegments(displayOccurrences, weeks, gridStart, gridEnd),
    [displayOccurrences, weeks, gridStart, gridEnd]
  );

  quickAddDateRef.current = quickAdd?.date ?? null;

  function closeQuickAdd() {
    const cell = quickAdd?.anchor;
    setQuickAdd(null);
    // Day cells aren't tab stops, so hand focus back to the one that was clicked.
    if (cell?.isConnected) {
      cell.tabIndex = -1;
      cell.focus({ preventScroll: true });
    }
  }

  // No sensors for Viewers: nothing can be dragged or resized.
  const pointerSensor = useSensor(PointerSensor, { activationConstraint: { distance: 5 } });
  const sensors = useSensors(...(isEditor ? [pointerSensor] : []));

  function handleDragStart(e: DragStartEvent) {
    isDraggingRef.current = true;
    const data = e.active.data.current;
    setActiveOcc((data?.occurrence as EventOccurrence) ??
        (data?.resizeOccurrence as EventOccurrence) ??
        (data?.resizeStartOccurrence as EventOccurrence) ??
        null
    );
  }

  async function handleDragEnd(e: DragEndEvent) {
    setActiveOcc(null);
    // Defer clearing the flag past this gesture's synthetic click event.
    setTimeout(() => {
      isDraggingRef.current = false;
    }, 0);

    if (!e.over) return; // invalid drop target: no-op, card/handle stays put
    const targetDate = e.over.id as string;

    const resizeStartOccurrence = e.active.data.current?.resizeStartOccurrence as
      | EventOccurrence
      | undefined;
    if (resizeStartOccurrence) {
      if (targetDate === resizeStartOccurrence.occurrenceDate) return; // dropped on its current start
      if (targetDate > resizeStartOccurrence.spanEndDate) return; // can't start after the end
      setKey(setOptimisticStart, occurrenceKey(resizeStartOccurrence), targetDate);
      inFlightRef.current++;
      try {
        const affected = unwrap(await moveOccurrenceStart(
          resizeStartOccurrence.event,
          resizeStartOccurrence.originalDate,
          targetDate,
          resizeStartOccurrence.spanEndDate,
          eventLockToken(resizeStartOccurrence.event, freshTokensRef.current)
        ));
        rememberEventToken(freshTokensRef.current, resizeStartOccurrence.event.id, affected);
        record(`Resize "${resizeStartOccurrence.event.name}"`, affected);
        startTransition(() => router.refresh());
      } catch (err) {
        dropKey(setOptimisticStart, occurrenceKey(resizeStartOccurrence));
        setError(err instanceof Error ? err.message : "Couldn't resize that event — it's back where it was. Please try again.");
        if (err instanceof Error && isEventConflict(err.message)) startTransition(() => router.refresh()); // show their version
      } finally {
        inFlightRef.current--;
      }
      return;
    }

    const resizeOccurrence = e.active.data.current?.resizeOccurrence as EventOccurrence | undefined;
    if (resizeOccurrence) {
      if (targetDate === resizeOccurrence.spanEndDate) return; // dropped on its current end
      if (targetDate < resizeOccurrence.occurrenceDate) return; // can't resize to before the start
      setKey(setOptimisticResize, occurrenceKey(resizeOccurrence), targetDate);
      inFlightRef.current++;
      try {
        const affected = unwrap(await extendOccurrenceSpan(
          resizeOccurrence.event,
          resizeOccurrence.originalDate,
          targetDate,
          eventLockToken(resizeOccurrence.event, freshTokensRef.current)
        ));
        const nextToken = rememberEventToken(freshTokensRef.current, resizeOccurrence.event.id, affected);
        record(`Resize "${resizeOccurrence.event.name}"`, affected);
        startTransition(() => router.refresh());
        // Open straight into editing so time/other details can be filled in
        // right after resizing — the resized occurrence's own spanEndDate
        // isn't reflected in the (not-yet-refreshed) occurrence object, so
        // it's patched in here rather than waiting on the refresh to land.
        // A non-recurring resize rewrote the event row, so the modal needs
        // the new lock token or its first Save would conflict with this resize.
        const event = nextToken ? { ...resizeOccurrence.event, updated_at: nextToken } : resizeOccurrence.event;
        setModal({ type: "edit", occurrence: { ...resizeOccurrence, event, spanEndDate: targetDate } });
      } catch (err) {
        dropKey(setOptimisticResize, occurrenceKey(resizeOccurrence));
        setError(err instanceof Error ? err.message : "Couldn't resize that event — it's back where it was. Please try again.");
        if (err instanceof Error && isEventConflict(err.message)) startTransition(() => router.refresh()); // show their version
      } finally {
        inFlightRef.current--;
      }
      return;
    }

    const occurrence = e.active.data.current?.occurrence as EventOccurrence | undefined;
    if (!occurrence) return;
    if (targetDate === occurrence.occurrenceDate) return; // dropped on its own cell

    if (needsDragScopePrompt(occurrence.event)) {
      // Show the card on the new day while the question is open; cancelling
      // drops this preview and it snaps back with nothing written.
      setKey(setOptimisticMove, occurrenceKey(occurrence), targetDate);
      setPendingDrag({ occurrence, targetDate });
      return;
    }
    await moveOne(occurrence, targetDate);
  }

  async function moveOne(occurrence: EventOccurrence, targetDate: string) {
    setKey(setOptimisticMove, occurrenceKey(occurrence), targetDate);
    inFlightRef.current++;
    try {
      const affected = unwrap(await moveOccurrence(
        occurrence.event,
        occurrence.originalDate,
        targetDate,
        eventLockToken(occurrence.event, freshTokensRef.current)
      ));
      rememberEventToken(freshTokensRef.current, occurrence.event.id, affected);
      record(`Move "${occurrence.event.name}"`, affected);
      startTransition(() => router.refresh());
    } catch (err) {
      dropKey(setOptimisticMove, occurrenceKey(occurrence));
      setError(err instanceof Error ? err.message : "Couldn't move that event — it's back where it was. Please try again.");
      if (err instanceof Error && isEventConflict(err.message)) startTransition(() => router.refresh()); // show their version
    } finally {
      inFlightRef.current--;
    }
  }

  async function moveSeries(occurrence: EventOccurrence, delta: number) {
    const eventId = occurrence.event.id;
    const bump = (by: number) =>
      setOptimisticSeries((prev) => {
        const sum = (prev[eventId] ?? 0) + by;
        const rest = { ...prev };
        if (sum === 0) delete rest[eventId];
        else rest[eventId] = sum;
        return rest;
      });
    bump(delta);
    inFlightRef.current++;
    try {
      const affected = unwrap(await shiftSeries(eventId, delta, eventLockToken(occurrence.event, freshTokensRef.current)));
      rememberEventToken(freshTokensRef.current, eventId, affected);
      record(`Move all "${occurrence.event.name}"`, affected);
      startTransition(() => router.refresh());
    } catch (err) {
      bump(-delta);
      setError(err instanceof Error ? err.message : "Couldn't move that series — it's back where it was. Please try again.");
      if (err instanceof Error && isEventConflict(err.message)) startTransition(() => router.refresh()); // show their version
    } finally {
      inFlightRef.current--;
    }
  }

  function cancelPendingDrag() {
    if (pendingDrag) dropKey(setOptimisticMove, occurrenceKey(pendingDrag.occurrence));
    setPendingDrag(null);
  }

  function choosePendingDrag(scope: "only" | "all") {
    if (!pendingDrag) return;
    const { occurrence, targetDate } = pendingDrag;
    setPendingDrag(null);
    if (scope === "only") {
      void moveOne(occurrence, targetDate);
      return;
    }
    dropKey(setOptimisticMove, occurrenceKey(occurrence));
    void moveSeries(occurrence, dragDelta(occurrence, targetDate));
  }

  const openEvent = useCallback((event: EventRow) => setModal({ type: "editEvent", event }), []);

  return (
    <LevelColorProvider colorMap={colorMap}>
      <OpenEventContext.Provider value={openEvent}>
      <EventSearchContext.Provider value={search}>
      <EventChecklistProvider progress={checklistProgress}>
      <FocusHighlighter />
      {notice && <InfoNotice message={notice} onDismiss={() => setNotice(null)} />}
      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      {deleteError && <ErrorBanner message={deleteError} onDismiss={dismissDeleteError} />}
      <DndContext
        id="calendar-dnd"
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <CalendarHeader
          monthStart={monthStart}
          levels={levels}
          onAddClick={
            isEditor
              ? () => {
                  setQuickAdd(null);
                  setModal({ type: "add", date: defaultAddDate });
                }
              : undefined
          }
          attention={attention}
          compareOpen={compareKey !== null}
          onToggleCompare={toggleCompare}
          onNavigate={navigate}
          onAddSeasonClick={isEditor ? () => setSeasonModal({ type: "add", date: seasonAddStart(defaultAddDate, todayStr()) }) : undefined}
        />
        <div className={compareKey ? "grid grid-cols-1 items-start gap-4 min-[1760px]:grid-cols-2 print:block" : undefined}>
        <div
          data-tour="calendar-grid"
          aria-busy={navPending}
          // The delay keeps fast loads from flickering; only a slow one dims.
          className={`min-w-0 ${navPending ? "opacity-60 transition-opacity delay-200 duration-base print:opacity-100" : "transition-opacity"}`}
        >
          <div className="sm:hidden print-hide">
            <MonthAgenda
              monthStart={monthStart}
              days={weeks.flat()}
              dayIndex={dayIndex}
              occurrences={displayOccurrences}
              seasonSegmentsByWeek={seasonSegmentsByWeek}
              onEventClick={(occ) => setModal({ type: "edit", occurrence: occ })}
              onHolidayClick={(holiday) => setHolidayModal({ type: "edit", holiday })}
              onSeasonClick={(season) => setSeasonModal({ type: "edit", season })}
              onAddClick={isEditor ? (date) => setQuickAdd({ date, anchor: null }) : undefined}
            />
          </div>
          <PrintFit className="hidden sm:block print-show">
          <CalendarGrid
            stickyHeader
            weeks={weeks}
            monthStart={monthStart}
            dayIndex={dayIndex}
            seasonSegmentsByWeek={seasonSegmentsByWeek}
            eventSegmentsByWeek={eventSegmentsByWeek}
            onDayClick={(date) => {
              if (isDraggingRef.current) return;
              if (!isEditor) {
                setNotice("View only. Ask an Editor to add events.");
                return;
              }
              // Same day while its popover is open: leave it (and its typed text) alone.
              if (date === quickAddDateRef.current) return;
              setQuickAdd({
                date,
                anchor: document.querySelector<HTMLElement>(`[data-date="${date}"]`),
              });
            }}
            onEventClick={(occ) => {
              if (isDraggingRef.current) return;
              setModal({ type: "edit", occurrence: occ });
            }}
            onHolidayClick={(holiday) => setHolidayModal({ type: "edit", holiday })}
            onSeasonClick={(season) => setSeasonModal({ type: "edit", season })}
          />
          </PrintFit>
        </div>
        {/* Read-only compare month: beside the main grid on very wide screens (1760px+, where each day column stays about 110px or wider), stacked below it otherwise, hidden on phones (the phone calendar is an agenda list). */}
        {compareKey && <div data-compare-pane className="print-hide hidden min-w-0 scroll-mt-28 sm:block">{compare}</div>}
        </div>
        <p className="print-footer hidden print-show">Printed {formatDateDisplay(todayStr())}</p>
        <DragOverlay>{activeOcc && <EventCardContent occurrence={activeOcc} lifted />}</DragOverlay>
      </DndContext>
      {pendingDrag && (
        <DragScopeModal
          occurrence={pendingDrag.occurrence}
          targetDate={pendingDrag.targetDate}
          delta={dragDelta(pendingDrag.occurrence, pendingDrag.targetDate)}
          onCancel={cancelPendingDrag}
          onOnlyThis={() => choosePendingDrag("only")}
          onAll={() => choosePendingDrag("all")}
        />
      )}
      {quickAdd && isEditor && (
        <QuickAddPopover
          key={quickAdd.date}
          date={quickAdd.date}
          anchor={quickAdd.anchor}
          levels={levels}
          onClose={() => {
            if (!ignoreCloseRef.current) closeQuickAdd();
          }}
          onSaved={() => {
            setQuickAdd(null);
            startTransition(() => router.refresh());
          }}
          onMoreOptions={(draft) => {
            setQuickAdd(null);
            setModal({ type: "add", date: draft.date, draft });
          }}
        />
      )}
      {modal.type !== "closed" && (
        <EventModal
          mode={modal.type === "add" ? "add" : "edit"}
          initialDate={modal.type === "add" ? modal.date : undefined}
          {...(modal.type === "add" && modal.draft ? handoffToModalInitial(modal.draft) : {})}
          event={modal.type === "edit" ? modal.occurrence.event : modal.type === "editEvent" ? modal.event : undefined}
          occurrence={modal.type === "edit" ? modal.occurrence : undefined}
          levels={levels}
          onClose={() => setModal({ type: "closed" })}
          onSaved={() => {
            setModal({ type: "closed" });
            router.refresh();
          }}
          onDeleted={() => {
            setModal({ type: "closed" });
            router.refresh();
          }}
          onDelete={(request) => {
            setModal({ type: "closed" });
            void requestDelete(request);
          }}
        />
      )}
      {holidayModal.type !== "closed" && (
        <HolidayModal
          mode="edit"
          holiday={holidayModal.holiday}
          onClose={() => setHolidayModal({ type: "closed" })}
          onSaved={() => {
            setHolidayModal({ type: "closed" });
            router.refresh();
          }}
          onDeleted={() => {
            setHolidayModal({ type: "closed" });
            router.refresh();
          }}
        />
      )}
      {seasonModal.type !== "closed" && (
        <SeasonModal
          mode={seasonModal.type}
          season={seasonModal.type === "edit" ? seasonModal.season : undefined}
          initialDate={seasonModal.type === "add" ? seasonModal.date : undefined}
          onClose={() => setSeasonModal({ type: "closed" })}
          onSaved={() => {
            setSeasonModal({ type: "closed" });
            router.refresh();
          }}
          onDeleted={() => {
            setSeasonModal({ type: "closed" });
            router.refresh();
          }}
        />
      )}
      </EventChecklistProvider>
      </EventSearchContext.Provider>
      </OpenEventContext.Provider>
    </LevelColorProvider>
  );
}
