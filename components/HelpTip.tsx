"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { placeTip, tipWidth, type TipPlacement } from "@/lib/helpTipPlacement";

const SHOW_DELAY_MS = 150;
const HIDE_DELAY_MS = 120;

interface HelpTipProps {
  /** What the tip is about; becomes the aria-label "Help: <topic>". */
  topic: string;
  /** The explanation. Keep it to a sentence or two. */
  children: ReactNode;
  /** When set, the trigger is this text (dotted underline) instead of a round "?". */
  text?: ReactNode;
  className?: string;
}

// Progressive disclosure for explanations that are not obvious at a glance.
// Opens on hover (mouse, 150ms), on keyboard focus, and on click/tap (which
// pins it); closes on Escape, outside press, scroll, resize or blur. The bubble
// is portalled to <body> at z-70 and clamped to the viewport, so it works
// inside modals and above the frozen bars. Never place it inside a <label>
// (a label would forward its clicks to this button). It never prints.
export default function HelpTip({ topic, children, text, className = "" }: HelpTipProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pos, setPos] = useState<TipPlacement | null>(null);
  const id = useId();

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const close = useCallback(() => {
    clear();
    setOpen(false);
    setPinned(false);
    setPos(null);
  }, [clear]);
  const openSoon = useCallback(() => {
    clear();
    timer.current = setTimeout(() => setOpen(true), SHOW_DELAY_MS);
  }, [clear]);
  const closeSoon = useCallback(() => {
    clear();
    timer.current = setTimeout(close, HIDE_DELAY_MS);
  }, [clear, close]);

  useEffect(() => clear, [clear]);
  // Joins the shared Escape stack so Escape closes the tip, not the modal under it.
  useEscapeKey(close, open);

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !bubbleRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setPos(
      placeTip(
        { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
        bubbleRef.current.offsetHeight,
        { w: window.innerWidth, h: window.innerHeight }
      )
    );
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || bubbleRef.current?.contains(t)) return;
      close();
    };
    const onScroll = (e: Event) => {
      if (bubbleRef.current && e.target instanceof Node && bubbleRef.current.contains(e.target)) return;
      close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close]);

  const base =
    "print-hide shrink-0 align-middle text-ink-3 transition-colors duration-fast ease-apple hover:text-navy focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy";
  const triggerClass = text
    ? `${base} cursor-help underline decoration-dotted decoration-ink-3 underline-offset-4 ${className}`
    : // 20px glyph; on touch the ::before grows the hit area to 44px without moving neighbours.
      `${base} relative inline-flex h-5 w-5 items-center justify-center rounded-full border border-line-strong bg-surface text-[13px] font-semibold leading-none coarse:before:absolute coarse:before:-inset-3 ${className}`;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={`Help: ${topic}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className={triggerClass}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          clear();
          if (open && pinned) return close();
          setOpen(true);
          setPinned(true);
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") openSoon();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse" && !pinned) closeSoon();
        }}
        onFocus={(e) => {
          if (e.target.matches(":focus-visible")) openSoon();
        }}
        onBlur={() => {
          if (open) close();
          else clear();
        }}
      >
        {text ?? "?"}
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={bubbleRef}
            id={id}
            role="tooltip"
            onPointerEnter={clear}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse" && !pinned) closeSoon();
            }}
            onClick={(e) => e.stopPropagation()}
            style={{
              left: pos?.left ?? 0,
              top: pos?.top ?? 0,
              width: pos?.width ?? tipWidth(window.innerWidth),
              visibility: pos ? "visible" : "hidden",
            }}
            className="print-hide fixed z-[70] max-h-[60vh] overflow-y-auto rounded-card bg-surface p-3 text-body font-normal normal-case tracking-normal text-ink shadow-pop"
          >
            {children}
          </div>,
          document.body
        )}
    </>
  );
}
