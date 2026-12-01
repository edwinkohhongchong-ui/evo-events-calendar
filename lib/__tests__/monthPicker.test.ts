import { describe, it, expect } from "vitest";
import { MAX_YEAR, MIN_YEAR } from "../dates";
import { gridMoveIndex, isMonthSelectable, monthHref, stepPickerYear } from "../monthPicker";

describe("monthPicker helpers", () => {
  it("builds the same href shape as the prev/next arrows", () => {
    expect(monthHref(2027, 7)).toBe("/?year=2027&month=7");
  });
  it("disables out-of-range years and months", () => {
    expect(isMonthSelectable(MIN_YEAR, 1)).toBe(true);
    expect(isMonthSelectable(MAX_YEAR, 12)).toBe(true);
    expect(isMonthSelectable(MIN_YEAR - 1, 12)).toBe(false);
    expect(isMonthSelectable(MAX_YEAR + 1, 1)).toBe(false);
    expect(isMonthSelectable(2027, 0)).toBe(false);
    expect(isMonthSelectable(2027, 13)).toBe(false);
  });
  it("steps the year within bounds only", () => {
    expect(stepPickerYear(2027, 1)).toBe(2028);
    expect(stepPickerYear(MIN_YEAR, -1)).toBeNull();
    expect(stepPickerYear(MAX_YEAR, 1)).toBeNull();
  });
  it("moves through the 3-column grid and stops at edges", () => {
    expect(gridMoveIndex(4, "ArrowRight")).toBe(5);
    expect(gridMoveIndex(5, "ArrowRight")).toBe(5);
    expect(gridMoveIndex(3, "ArrowLeft")).toBe(3);
    expect(gridMoveIndex(4, "ArrowDown")).toBe(7);
    expect(gridMoveIndex(10, "ArrowDown")).toBe(10);
    expect(gridMoveIndex(1, "ArrowUp")).toBe(1);
    expect(gridMoveIndex(6, "Home")).toBe(0);
    expect(gridMoveIndex(6, "End")).toBe(11);
  });
});
