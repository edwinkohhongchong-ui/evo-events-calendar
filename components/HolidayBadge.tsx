import { FlagIcon } from "./icons";
import { holidayBaseName, isOffInLieu, isPublicHoliday } from "@/lib/publicHoliday";
import type { HolidayRow } from "@/lib/types";

// Visual for a holiday name. Singapore public holidays are a bordered navy-tint
// badge with bold text (border + weight, so it survives black-and-white print);
// off-in-lieu days use a dashed border and an "In lieu" tag. Anything else
// stays quiet plain text. `muted` is for out-of-month days. `wrap` lets the
// name run to two lines instead of truncating (narrow compare cells).
export default function HolidayBadge({
  holiday,
  muted = false,
  large = false,
  wrap = false,
}: {
  holiday: HolidayRow;
  muted?: boolean;
  large?: boolean;
  wrap?: boolean;
}) {
  const size = large ? "text-body" : "text-chip";
  // Wrap mode (narrow compare cells): never let the label shrink to a sliver,
  // which is what made long names stack one letter per line. A word longer
  // than the cell is clipped, not broken.
  const nameCls = wrap ? "line-clamp-2 min-w-0" : "truncate";
  const minW = wrap ? "min-w-[4.5rem]" : "min-w-0";
  if (!isPublicHoliday(holiday)) {
    return (
      <span
        title={holiday.name}
        className={`inline-flex ${minW} max-w-full ${wrap ? "items-start" : "items-center"} gap-0.5 ${large ? "text-body" : "text-chip"} ${muted ? "text-ink-3/60" : "text-ink-2"}`}
      >
        <FlagIcon className={`${large ? "!h-3.5 !w-3.5" : "!h-3 !w-3"} shrink-0 text-danger/70 ${wrap ? "mt-0.5" : ""}`} />
        <span className={nameCls}>{holiday.name}</span>
      </span>
    );
  }
  const lieu = isOffInLieu(holiday);
  const baseName = holidayBaseName(holiday);
  return (
    <span
      title={`${baseName} (${lieu ? "off in lieu" : "public holiday"})`}
      className={[
        `holiday-public inline-flex ${minW} max-w-full items-center gap-1 rounded-chip border px-1.5 py-px font-semibold leading-4`,
        size,
        lieu ? "border-dashed" : "border-solid",
        muted ? "border-navy/30 bg-navy-50/60 text-navy/60" : "border-navy bg-navy-50 text-navy",
      ].join(" ")}
    >
      <FlagIcon className={`${large ? "!h-3.5 !w-3.5" : "!h-3 !w-3"} shrink-0`} />
      <span className="sr-only">{lieu ? "Public holiday, off in lieu: " : "Public holiday: "}</span>
      <span className={nameCls}>{baseName}</span>
      {lieu && (
        <span aria-hidden="true" className="shrink-0 font-normal">
          · In lieu
        </span>
      )}
    </span>
  );
}
