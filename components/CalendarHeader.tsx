"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format, addMonths, subMonths } from "date-fns";
import { LevelRow } from "@/lib/types";
import { useIsEditor } from "@/lib/roleContext";
import MonthPicker from "./MonthPicker";
import LevelModal from "./LevelModal";
import LevelChips from "./LevelChips";
import Button from "./ui/Button";
import IconButton from "./ui/IconButton";
import { useEventSearch } from "@/lib/eventSearchContext";
import { monthKey, printHref } from "@/lib/printMonths";
import { storedPaperQuery } from "@/lib/paper";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { addMenuMoveIndex, PHONE_QUERY } from "@/lib/addMenu";
import { CalendarIcon, ColumnsIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, PrinterIcon, SearchIcon, TagPlusIcon, XIcon } from "./icons";

// A plain left-click goes through the board's transition (so it can show a
// pending state); modified clicks (new tab / window) are left to the browser.
function handleNavClick(e: React.MouseEvent, href: string, onNavigate: (href: string) => void) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  onNavigate(href);
}

// Prev/next stay real links (middle-click, open in new tab) styled as
// icon-only buttons with a CSS tooltip, since IconButton renders a <button>.
function NavChevron({ href, label, icon, onNavigate }: { href: string; label: string; icon: ReactNode; onNavigate: (href: string) => void }) {
  return (
    <span className="group relative inline-flex">
      <Link
        href={href}
        aria-label={label}
        onClick={(e) => handleNavClick(e, href, onNavigate)}
        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-ink-2 transition-colors duration-fast ease-apple hover:bg-fill hover:text-navy active:bg-line [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
      >
        {icon}
      </Link>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-full z-50 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-chip bg-ink px-2 py-1 text-micro font-medium text-white opacity-0 transition-opacity delay-300 duration-fast group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}

// One "+" button for every width. Desktop: straight to Add event (title and
// N shortcut unchanged; "+ Season" sits beside it). Phones, where the bar has
// no room for a second button: if seasons can be added, the same "+" opens a
// two-item menu (Event / Season); otherwise it adds an event directly.
function AddButton({ onAddClick, onAddSeasonClick }: { onAddClick?: () => void; onAddSeasonClick?: () => void }) {
  const [phone, setPhone] = useState(false);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const hasMenu = phone && !!onAddSeasonClick;

  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const sync = () => setPhone(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (!hasMenu) setOpen(false);
  }, [hasMenu]);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) wrapRef.current?.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();
  }, []);
  useEscapeKey(() => close(), open);
  useEffect(() => {
    if (!open) return;
    itemRefs.current[0]?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, close]);

  function pick(fn?: () => void) {
    close(false);
    fn?.();
  }
  function onMenuKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Tab") return close(false);
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[];
    const cur = items.indexOf(document.activeElement as HTMLButtonElement);
    items[addMenuMoveIndex(cur < 0 ? 0 : cur, items.length, e.key)]?.focus();
  }

  const itemClass =
    "flex min-h-[44px] w-full items-center gap-2.5 px-4 text-left text-ui font-medium text-ink transition-colors duration-fast ease-apple hover:bg-fill focus-visible:bg-fill";

  return (
    <div ref={wrapRef} className="relative">
      <Button
        variant="primary"
        size="sm"
        icon={<PlusIcon />}
        data-tour="add-event-button"
        title={hasMenu ? "Add event or season" : "Add event (N)"}
        aria-label={hasMenu ? "Add event or season" : "Add event"}
        aria-haspopup={hasMenu ? "menu" : undefined}
        aria-expanded={hasMenu ? open : undefined}
        aria-controls={hasMenu && open ? menuId : undefined}
        className="[@media(pointer:coarse)]:min-h-[44px]"
        onClick={() => (hasMenu ? setOpen((o) => !o) : onAddClick?.())}
      >
        <span className="hidden sm:inline">Add event</span>
      </Button>
      {hasMenu && open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Add"
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 top-full z-50 mt-1.5 w-44 overflow-hidden rounded-card border border-line bg-white py-1 shadow-lg"
        >
          <button ref={(el) => { itemRefs.current[0] = el; }} type="button" role="menuitem" className={itemClass} onClick={() => pick(onAddClick)}>
            <PlusIcon className="text-navy" />
            Event
          </button>
          <button ref={(el) => { itemRefs.current[1] = el; }} type="button" role="menuitem" className={itemClass} onClick={() => pick(onAddSeasonClick)}>
            <CalendarIcon className="text-navy" />
            Season
          </button>
        </div>
      )}
    </div>
  );
}

interface CalendarHeaderProps {
  monthStart: Date;
  levels: LevelRow[];
  onAddClick?: () => void;
  onAddSeasonClick?: () => void;
  // Overdue pill, streamed in by the page; renders nothing until/unless it has rows.
  attention?: ReactNode;
  // Month navigation goes through the board so it can show a pending state.
  onNavigate: (href: string) => void;
  // Side-by-side compare: the button toggles it. Not offered on phones.
  compareOpen: boolean;
  onToggleCompare: () => void;
}

type LevelModalState = { type: "closed" } | { type: "add" } | { type: "edit"; level: LevelRow };

const SM_QUERY = "(min-width: 640px)";
function subscribeSm(cb: () => void) {
  const mql = window.matchMedia(SM_QUERY);
  mql.addEventListener("change", cb);
  return () => mql.removeEventListener("change", cb);
}

export default function CalendarHeader({ monthStart, levels, onAddClick, onAddSeasonClick, attention, onNavigate, compareOpen, onToggleCompare }: CalendarHeaderProps) {
  const router = useRouter();
  const isEditor = useIsEditor();
  // The overdue pill is one element: in the bar from sm up, under the legend on phones. The server render assumes wide.
  const attentionInBar = useSyncExternalStore(subscribeSm, () => window.matchMedia(SM_QUERY).matches, () => true);
  const prev = subMonths(monthStart, 1);
  const next = addMonths(monthStart, 1);
  const [levelModal, setLevelModal] = useState<LevelModalState>({ type: "closed" });
  const nextSortOrder = levels.length > 0 ? Math.max(...levels.map((l) => l.sort_order)) + 1 : 0;

  // Search: an icon that expands into an input. On phones the open input
  // overlays the whole bar (so the bar stays one row); from sm up it sits inline.
  const { query, setQuery, active: searchActive, matchCount } = useEventSearch();
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const showSearch = searchOpen || searchActive;
  const openSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }, []);
  function clearSearch() {
    setQuery("");
    setSearchOpen(false);
  }

  // Keyboard shortcuts: T = this month, ←/→ = previous/next month, N = new
  // event (Editors), / = search, Esc = clear search. Ignored while typing, with modifier keys held, or while
  // any dialog (modal, drawer, tour) is open.
  const prevHref = `/?year=${prev.getFullYear()}&month=${prev.getMonth() + 1}`;
  const nextHref = `/?year=${next.getFullYear()}&month=${next.getMonth() + 1}`;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      if (document.querySelector('[role="dialog"]')) return;
      const key = e.key.toLowerCase();
      if (key === "escape" && searchActive) {
        setQuery("");
        setSearchOpen(false);
      } else if (key === "/") openSearch();
      else if (key === "t") onNavigate("/");
      else if (e.key === "ArrowLeft") onNavigate(prevHref);
      else if (e.key === "ArrowRight") onNavigate(nextHref);
      else if (key === "n" && isEditor && onAddClick) onAddClick();
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onNavigate, prevHref, nextHref, isEditor, onAddClick, searchActive, setQuery, openSearch]);

  // The title row sticks under the top bar while the month scrolls. A
  // sentinel above it tells us when it is stuck so a hairline can appear.
  // The wrapper uses `contents` so the sticky row's containing block is the
  // tall calendar column, not this short header (sticky is bounded by its parent).
  const sentinelRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  // The bar sticks `navH - 1` px below the viewport top (under the sticky
  // navbar), so the sentinel must be judged against that line, not top 0.
  const [navH, setNavH] = useState(50);
  useEffect(() => {
    const read = () => {
      const v = parseFloat(document.documentElement.style.getPropertyValue("--nav-h"));
      if (Number.isFinite(v) && v > 0) setNavH(Math.round(v));
    };
    read();
    window.addEventListener("evo:nav-h", read);
    return () => window.removeEventListener("evo:nav-h", read);
  }, []);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting), {
      threshold: 0,
      rootMargin: `-${Math.max(navH - 1, 0)}px 0px 0px 0px`,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [navH]);

  // Publish the bar's rendered height as --month-bar-h so the weekday row in
  // CalendarGrid can stick directly beneath it at any width (the bar wraps or
  // grows with search, chips, etc.). CSS falls back to 56px before this runs.
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--month-bar-h", `${el.getBoundingClientRect().height}px`);
    publish();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--month-bar-h");
    };
  }, []);

  return (
    <div className="contents">
      <div ref={sentinelRef} aria-hidden="true" className="h-px -mb-px" />
      <div
        ref={barRef}
        className={[
          "print-header sticky top-[calc(var(--nav-h,50px)-1px)] z-30 print:static print:bg-transparent print:backdrop-blur-none -mx-1 mb-1 flex items-center gap-x-2 gap-y-2 sm:flex-wrap sm:gap-x-4 bg-canvas/95 px-1 py-2 backdrop-blur-sm transition-[border-color] duration-fast",
          "border-b",
          stuck ? "border-line" : "border-transparent",
        ].join(" ")}
      >
        <div className="flex items-center gap-1 sm:gap-2">
          <MonthPicker monthStart={monthStart} onNavigate={onNavigate} />
          <div className="flex items-center gap-0.5 print:hidden">
            <NavChevron
              href={prevHref}
              label={`${format(prev, "MMMM yyyy")} (←)`}
              icon={<ChevronLeftIcon />}
              onNavigate={onNavigate}
            />
            <NavChevron
              href={nextHref}
              label={`${format(next, "MMMM yyyy")} (→)`}
              icon={<ChevronRightIcon />}
              onNavigate={onNavigate}
            />
          </div>
          <Link
            href="/"
            onClick={(e) => handleNavClick(e, "/", onNavigate)}
            title="Jump to this month (T)"
            className="print:hidden inline-flex min-h-[36px] items-center rounded-pill bg-fill px-3 sm:px-4 [@media(pointer:coarse)]:min-h-[44px] text-body font-medium text-navy transition-colors duration-fast ease-apple hover:bg-line"
          >
            Today
          </Link>
        </div>
        {/* Mounted once: in the bar from sm up, below the bar on phones (see attentionInBar). */}
        {attentionInBar && <div className="sm:empty:hidden print:hidden">{attention}</div>}
        <div className="ml-auto flex items-center gap-2 print:hidden">
          {showSearch ? (
            <div className="absolute inset-0 z-10 flex items-center gap-2 bg-canvas px-2 sm:static sm:inset-auto sm:bg-transparent sm:px-0">
              <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
                <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 !h-4 !w-4 -translate-y-1/2 text-ink-3" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      clearSearch();
                    }
                  }}
                  placeholder="Search events"
                  aria-label="Search events"
                  className="w-full min-h-[36px] rounded-pill border border-line-strong bg-white pl-8 pr-3 text-ui text-ink placeholder:text-ink-3 [@media(pointer:coarse)]:min-h-[44px] [&::-webkit-search-cancel-button]:hidden"
                />
              </div>
              {searchActive && (
                <span role="status" className="shrink-0 whitespace-nowrap text-body text-ink-2">
                  {matchCount === 0 ? (
                    "No match this month."
                  ) : (
                    <>
                      {matchCount} {matchCount === 1 ? "match" : "matches"}
                      <span className="hidden sm:inline"> this month</span>
                    </>
                  )}
                </span>
              )}
              <IconButton label="Clear search (Esc)" icon={<XIcon />} onClick={clearSearch} />
            </div>
          ) : (
            <IconButton label="Search events (/)" icon={<SearchIcon />} onClick={openSearch} data-tour="search-button" />
          )}
          <Button
            variant={compareOpen ? "secondary" : "ghost"}
            size="sm"
            icon={<ColumnsIcon />}
            className="hidden sm:inline-flex"
            aria-label="Compare months"
            aria-pressed={compareOpen}
            title={compareOpen ? "Close compare" : "Compare with another month"}
            onClick={onToggleCompare}
            data-tour="compare-button"
          >
            <span className="hidden lg:inline">Compare</span>
          </Button>
          {/* Printable month overview (print CSS in globals.css). Opens the same
              print preview as Print Calendar. Hidden on phones to keep the bar one row; shown for Editors and Viewers alike. */}
          <span className="hidden sm:inline-flex">
            <IconButton label="Print this month" icon={<PrinterIcon />} onClick={() => router.push(`${printHref([monthKey(monthStart.getFullYear(), monthStart.getMonth() + 1)])}&from=calendar${storedPaperQuery()}`)} />
          </span>
          {isEditor && (
            <>
            <Button
              variant="ghost"
              size="sm"
              icon={<TagPlusIcon />}
              className="hidden sm:inline-flex"
              onClick={() => setLevelModal({ type: "add" })}
              aria-label="Add category"
              title="Add category"
            >
              <span className="hidden 2xl:inline">Category</span>
            </Button>
            {onAddSeasonClick && (
              <Button
                variant="secondary"
                size="sm"
                className="hidden sm:inline-flex"
                onClick={onAddSeasonClick}
              >
                + Season
              </Button>
            )}
            <AddButton onAddClick={onAddClick} onAddSeasonClick={onAddSeasonClick} />
            </>
          )}
        </div>
      </div>

      <div className="print-legend mb-3 mt-2">
        <LevelChips
          levels={levels}
          onEdit={isEditor ? (level) => setLevelModal({ type: "edit", level }) : undefined}
        />
      </div>
      {!attentionInBar && <div className="-mt-1 mb-3 empty:hidden print:hidden">{attention}</div>}

      {levelModal.type !== "closed" && (
        <LevelModal
          mode={levelModal.type}
          level={levelModal.type === "edit" ? levelModal.level : undefined}
          nextSortOrder={nextSortOrder}
          onClose={() => setLevelModal({ type: "closed" })}
          onSaved={() => {
            setLevelModal({ type: "closed" });
            router.refresh();
          }}
          onDeleted={() => {
            setLevelModal({ type: "closed" });
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
