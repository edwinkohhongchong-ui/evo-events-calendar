import type { HolidayRow } from "./types";

// Singapore public holidays are the two "National (SG Public Holiday...)" types
// (the provisional one is a not-yet-gazetted date, still highlighted).
// "National (SG Observance)" and every other type are NOT public holidays.
type HolidayLike = Pick<HolidayRow, "name" | "type">;

// Canonical "(Off in lieu)"; also tolerates "(Off-in-lieu)", "(In-Lieu)", "(In lieu)", "(Observed)" (existing seed rows).
const IN_LIEU_SUFFIX = /\s*\((?:off[\s-]+in[\s-]+lieu|in[\s-]+lieu|observed)\)\s*$/i;

export function isPublicHoliday(h: HolidayLike): boolean {
  return h.type.startsWith("National (SG Public Holiday");
}

// Off in lieu = the day off given when a public holiday falls on a Sunday.
// No schema change: it is a public-holiday row named "<Holiday> (Off in lieu)".
export function isOffInLieu(h: HolidayLike): boolean {
  return isPublicHoliday(h) && IN_LIEU_SUFFIX.test(h.name);
}

// Name without the "(Off in lieu)" suffix, for display next to an "In lieu" tag.
export function holidayBaseName(h: HolidayLike): string {
  return isOffInLieu(h) ? h.name.replace(IN_LIEU_SUFFIX, "").trim() : h.name;
}
