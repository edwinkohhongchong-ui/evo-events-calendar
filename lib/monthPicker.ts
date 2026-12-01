import { MAX_YEAR, MIN_YEAR } from "./dates";

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

// Same URL shape the prev/next arrows use, so the jump goes through the
// existing `/?year=&month=` navigation.
export function monthHref(year: number, month: number): string {
  return `/?year=${year}&month=${month}`;
}

export function isYearInRange(year: number): boolean {
  return Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR;
}

// month is 1-12.
export function isMonthSelectable(year: number, month: number): boolean {
  return isYearInRange(year) && Number.isInteger(month) && month >= 1 && month <= 12;
}

// Year the picker shows after a chevron press; null when it would leave the bounds.
export function stepPickerYear(year: number, delta: 1 | -1): number | null {
  const next = year + delta;
  return isYearInRange(next) ? next : null;
}

// Arrow-key target in the 4x3 grid (index 0-11, 3 columns); stays put at the edges.
export function gridMoveIndex(index: number, key: string): number {
  const cols = 3;
  switch (key) {
    case "ArrowLeft": return index % cols === 0 ? index : index - 1;
    case "ArrowRight": return index % cols === cols - 1 ? index : index + 1;
    case "ArrowUp": return index - cols < 0 ? index : index - cols;
    case "ArrowDown": return index + cols > 11 ? index : index + cols;
    case "Home": return 0;
    case "End": return 11;
    default: return index;
  }
}
