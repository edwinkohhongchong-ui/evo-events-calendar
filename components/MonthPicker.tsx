"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { todayDate } from "@/lib/dates";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { gridMoveIndex, isMonthSelectable, isYearInRange, monthHref, MONTH_SHORT, stepPickerYear } from "@/lib/monthPicker";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";

// The month title doubles as a button that opens a year + month grid, so a
// leader can jump straight to any month. Navigation reuses the same
// `/?year=&month=` URLs as the prev/next arrows.
export default function MonthPicker({ monthStart }: { monthStart: Date }) {
  const router = useRouter();
  const year = monthStart.getFullYear();
  const month = monthStart.getMonth() + 1;
  const [open, setOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(year);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelId = useId();
  const today = todayDate();
  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth() + 1;

  function close(restoreFocus = true) {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }
  useEscapeKey(() => close(), open);

  function toggle() {
    if (open) return close();
    setPickerYear(year);
    setOpen(true);
  }

  // Focus the shown month on open (or the first enabled one when browsing another year).
  useEffect(() => {
    if (!open) return;
    const target = pickerYear === year ? month - 1 : 0;
    cellRefs.current[target]?.focus();
    // Only on open; year chevrons keep focus where it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) close(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function pick(m: number) {
    if (!isMonthSelectable(pickerYear, m)) return;
    close();
    if (pickerYear !== year || m !== month) router.push(monthHref(pickerYear, m));
  }

  function onGridKeyDown(e: React.KeyboardEvent, index: number) {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    // Keep the calendar's own ←/→ month shortcuts from also firing.
    e.preventDefault();
    e.stopPropagation();
    cellRefs.current[gridMoveIndex(index, e.key)]?.focus();
  }

  const prevYear = stepPickerYear(pickerYear, -1);
  const nextYear = stepPickerYear(pickerYear, 1);
  const yearBtn =
    "inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-2 transition-colors duration-fast ease-apple hover:bg-fill hover:text-navy disabled:pointer-events-none disabled:opacity-30 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11";

  return (
    <div ref={wrapRef} className="relative">
      <h1>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title="Jump to a month"
        onClick={toggle}
        // Fixed width sized for the longest title ("September 2027") so the
        // arrows and Today never shift as the month name changes. Print has no
        // arrows, so it shrinks back to content there.
        className="block print:mx-0 print:min-w-0 print:p-0 -mx-1.5 min-w-[9.75rem] sm:min-w-[14.5rem] rounded-ctl px-1.5 text-left text-title sm:text-display tabular-nums text-navy transition-colors duration-fast ease-apple hover:bg-fill aria-expanded:bg-fill [@media(pointer:coarse)]:min-h-[44px]"
      >
        {format(monthStart, "MMMM yyyy")}
      </button>
      </h1>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Choose a month"
          className="absolute left-0 top-full z-50 mt-1.5 w-[min(17rem,calc(100vw-1.5rem))] rounded-card bg-surface p-3 text-ink shadow-pop"
        >
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label="Previous year" disabled={prevYear === null} onClick={() => prevYear !== null && setPickerYear(prevYear)} className={yearBtn}>
              <ChevronLeftIcon />
            </button>
            <span aria-live="polite" className="text-ui font-semibold tabular-nums text-navy">{pickerYear}</span>
            <button type="button" aria-label="Next year" disabled={nextYear === null} onClick={() => nextYear !== null && setPickerYear(nextYear)} className={yearBtn}>
              <ChevronRightIcon />
            </button>
          </div>
          <div role="group" aria-label={`Months of ${pickerYear}`} className="grid grid-cols-3 gap-1.5">
            {MONTH_SHORT.map((label, i) => {
              const m = i + 1;
              const selected = pickerYear === year && m === month;
              const isToday = pickerYear === todayYear && m === todayMonth;
              const enabled = isYearInRange(pickerYear) && isMonthSelectable(pickerYear, m);
              return (
                <button
                  key={label}
                  ref={(el) => {
                    cellRefs.current[i] = el;
                  }}
                  type="button"
                  disabled={!enabled}
                  aria-current={selected ? "date" : undefined}
                  aria-label={`${format(new Date(pickerYear, i, 1), "MMMM yyyy")}${isToday ? " (this month)" : ""}`}
                  onClick={() => pick(m)}
                  onKeyDown={(e) => onGridKeyDown(e, i)}
                  className={[
                    "relative inline-flex min-h-[36px] items-center justify-center rounded-ctl text-body font-medium transition-colors duration-fast ease-apple disabled:pointer-events-none disabled:opacity-30 [@media(pointer:coarse)]:min-h-[44px]",
                    selected ? "bg-navy text-white" : "text-ink hover:bg-fill",
                    isToday && !selected ? "ring-1 ring-inset ring-gold" : "",
                  ].join(" ")}
                >
                  {label}
                  {isToday && <span aria-hidden="true" className="absolute bottom-1 h-1 w-1 rounded-full bg-gold" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
