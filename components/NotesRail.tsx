"use client";

import { useState, type ReactNode } from "react";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { XIcon } from "./icons";

interface Props {
  label: string;
  side: "left" | "right";
  // Compare is open: from the 2-up breakpoint the panel collapses into a slim rail.
  compare: boolean;
  // The streamed notes panel (server-rendered, already inside its own Suspense).
  children: ReactNode;
}

// Wraps a notes panel. Without Compare, or below the 2-up breakpoint, it is
// invisible: the panel stays in its normal column. With Compare at 2-up the
// column is only a rail wide, so the same panel is hidden and a vertical tab
// opens it as a floating card instead. One panel instance either way, so a
// half-typed note survives opening and closing, and the layout never waits on it.
export default function NotesRail({ label, side, compare, children }: Props) {
  const [open, setOpen] = useState(false);
  useEscapeKey(() => setOpen(false), compare && open);

  if (!compare) return <>{children}</>;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`${open ? "Close" : "Open"} ${label}`}
        className="sticky top-24 hidden h-40 w-11 items-center justify-center rounded-card border border-line bg-surface text-ui font-medium text-navy hover:bg-fill focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy min-[1760px]:flex"
      >
        <span className="[writing-mode:vertical-rl]">{label}</span>
      </button>
      {open && <div className="fixed inset-0 z-40 hidden bg-black/20 min-[1760px]:block" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div
        className={
          open
            ? `min-[1760px]:fixed min-[1760px]:top-24 ${side === "left" ? "min-[1760px]:left-4" : "min-[1760px]:right-4"} min-[1760px]:z-50 min-[1760px]:max-h-[calc(100vh-7rem)] min-[1760px]:w-[24rem] min-[1760px]:overflow-y-auto min-[1760px]:rounded-card min-[1760px]:bg-canvas min-[1760px]:p-3 min-[1760px]:shadow-pop`
            : "min-[1760px]:hidden"
        }
        role={open ? "dialog" : undefined}
        aria-label={open ? label : undefined}
      >
        {open && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={`Close ${label}`}
            className="mb-2 ml-auto hidden h-7 w-7 items-center justify-center rounded-full text-ink-2 hover:bg-fill hover:text-ink min-[1760px]:flex"
          >
            <XIcon className="!h-4 !w-4" />
          </button>
        )}
        {children}
      </div>
    </>
  );
}
