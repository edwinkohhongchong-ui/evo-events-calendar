"use client";

import { useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { format } from "date-fns";
import MonthPicker from "./MonthPicker";
import IconButton from "./ui/IconButton";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "./icons";
import { compareHref, defaultCompareKey, shiftMonthKey } from "@/lib/compare";
import { monthKey } from "@/lib/printMonths";

// Header of the read-only compare pane: pick any year + month, step by month,
// jump back to "same month last year", or close. It only changes the
// `compare` URL param, so the main calendar is untouched.
export default function CompareHeader({ mainYear, mainMonth, year, month }: { mainYear: number; mainMonth: number; year: number; month: number }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const key = monthKey(year, month);
  const lastYearKey = defaultCompareKey(mainYear, mainMonth);
  const prevKey = shiftMonthKey(key, -1);
  const nextKey = shiftMonthKey(key, 1);

  const go = (next: string | null) => startTransition(() => router.push(compareHref(searchParams.toString(), next), { scroll: false }));
  const buildHref = (y: number, m: number) => compareHref(searchParams.toString(), monthKey(y, m));

  return (
    <div className={["mb-2 flex flex-wrap items-center gap-x-1 gap-y-1", pending ? "opacity-60" : ""].join(" ")} aria-busy={pending}>
      <span className="mr-1 rounded-pill bg-gold-50 px-2 py-0.5 text-micro font-semibold text-navy">Compare</span>
      <span className="mr-1 text-body text-ink-2">View only · events only</span>
      <IconButton label="Previous month" icon={<ChevronLeftIcon />} disabled={!prevKey} onClick={() => prevKey && go(prevKey)} />
      <MonthPicker
        compact
        monthStart={new Date(year, month - 1, 1)}
        buildHref={buildHref}
        onNavigate={(href) => startTransition(() => router.push(href, { scroll: false }))}
      />
      <IconButton label="Next month" icon={<ChevronRightIcon />} disabled={!nextKey} onClick={() => nextKey && go(nextKey)} />
      <button
        type="button"
        disabled={key === lastYearKey}
        onClick={() => go(lastYearKey)}
        title={`Show ${format(new Date(Number(lastYearKey.slice(0, 4)), Number(lastYearKey.slice(5, 7)) - 1, 1), "MMMM yyyy")}`}
        className="ml-1 inline-flex min-h-[32px] items-center rounded-pill bg-fill px-3 text-body font-medium text-navy transition-colors duration-fast ease-apple hover:bg-line disabled:pointer-events-none disabled:opacity-40 [@media(pointer:coarse)]:min-h-[44px]"
      >
        Same month last year
      </button>
      <span className="ml-auto">
        <IconButton label="Close compare" icon={<XIcon />} onClick={() => go(null)} />
      </span>
    </div>
  );
}
