import { MAX_YEAR, MIN_YEAR } from "./dates";
import { monthKey, parseMonthKey, type PrintMonth } from "./printMonths";

// Side-by-side compare lives in the URL as `?compare=YYYY-MM` so it survives a
// refresh. Anything that isn't a well-formed, in-range key is ignored.
export const COMPARE_PARAM = "compare";

export function parseCompareParam(raw: unknown): PrintMonth | null {
  return typeof raw === "string" ? parseMonthKey(raw) : null;
}

/** "Same month last year" for the month on the main grid (clamped to the supported years). */
export function defaultCompareKey(year: number, month: number): string {
  return monthKey(Math.max(MIN_YEAR, year - 1), month);
}

/** The key `delta` months away, or null when it would leave the supported years. */
export function shiftMonthKey(key: string, delta: number): string | null {
  const parsed = parseMonthKey(key);
  if (!parsed) return null;
  const index = parsed.year * 12 + (parsed.month - 1) + delta;
  const year = Math.floor(index / 12);
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  return monthKey(year, (index % 12) + 1);
}

/** Current query string with `compare` set (or removed when key is null); other params are kept. */
export function compareHref(search: string, key: string | null): string {
  const params = new URLSearchParams(search);
  if (key) params.set(COMPARE_PARAM, key);
  else params.delete(COMPARE_PARAM);
  const qs = params.toString();
  return qs ? `/?${qs}` : "/";
}

/** Keeps an open compare pane when the main month navigates (`/?year=&month=` links and Today). */
export function withCompare(href: string, key: string | null): string {
  if (!key) return href;
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.set(COMPARE_PARAM, key);
  return `${path}?${params.toString()}`;
}
