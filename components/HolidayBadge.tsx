import { FlagIcon } from "./icons";
import { holidayBaseName, isOffInLieu, isPublicHoliday } from "@/lib/publicHoliday";
import type { HolidayRow } from "@/lib/types";

// Visual for a holiday name. Singapore public holidays are a bordered navy-tint
// badge with bold text (border + weight, so it survives black-and-white print);
// off-in-lieu days use a dashed border and an "In lieu" tag. Anything else
// stays quiet plain text. `muted` is for out-of-month days.
export default function HolidayBadge({
  holiday,
  muted = false,
  large = false,
}: {
  holiday: HolidayRow;
  muted?: boolean;
  large?: boolean;
}) {
  const size = large ? "text-body" : "text-chip";
  if (!isPublicHoliday(holiday)) {
    return (
      <span className={`inline-flex min-w-0 items-center gap-0.5 ${large ? "text-body" : "text-micro"} ${muted ? "text-ink-3/60" : "text-ink-2"}`}>
        <FlagIcon className={`${large ? "!h-3.5 !w-3.5" : "!h-3 !w-3"} shrink-0 text-danger/70`} />
        <span className="truncate">{holiday.name}</span>
      </span>
    );
  }
  const lieu = isOffInLieu(holiday);
  return (
    <span
      className={[
        "holiday-public inline-flex min-w-0 max-w-full items-center gap-1 rounded-chip border px-1.5 py-px font-semibold leading-4",
        size,
        lieu ? "border-dashed" : "border-solid",
        muted ? "border-navy/30 bg-navy-50/60 text-navy/60" : "border-navy bg-navy-50 text-navy",
      ].join(" ")}
    >
      <FlagIcon className={`${large ? "!h-3.5 !w-3.5" : "!h-3 !w-3"} shrink-0`} />
      <span className="truncate">{holidayBaseName(holiday)}</span>
      {lieu && <span className="shrink-0 font-normal">· In lieu</span>}
    </span>
  );
}
