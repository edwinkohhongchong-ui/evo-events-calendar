import { describe, it, expect } from "vitest";
import { MAX_YEAR, MIN_YEAR } from "../dates";
import { compareHref, defaultCompareKey, parseCompareParam, shiftMonthKey, withCompare } from "../compare";

describe("parseCompareParam", () => {
  it("accepts a strict YYYY-MM key", () => {
    expect(parseCompareParam("2025-03")).toMatchObject({ year: 2025, month: 3, key: "2025-03" });
    expect(parseCompareParam(`${MIN_YEAR}-01`)).not.toBeNull();
    expect(parseCompareParam(`${MAX_YEAR}-12`)).not.toBeNull();
  });
  it("ignores anything malformed or out of range", () => {
    for (const bad of ["2025-3", "2025-13", "2025-00", "25-03", "2025/03", "2025-03-01", " 2025-03", "", "abc", `${MIN_YEAR - 1}-05`, `${MAX_YEAR + 1}-05`]) {
      expect(parseCompareParam(bad)).toBeNull();
    }
    expect(parseCompareParam(undefined)).toBeNull();
    expect(parseCompareParam(["2025-03"])).toBeNull();
    expect(parseCompareParam(202503)).toBeNull();
  });
});

describe("defaultCompareKey", () => {
  it("is the same month one year earlier", () => {
    expect(defaultCompareKey(2026, 12)).toBe("2025-12");
    expect(defaultCompareKey(2026, 1)).toBe("2025-01");
  });
  it("clamps at the earliest supported year", () => {
    expect(defaultCompareKey(MIN_YEAR, 6)).toBe(`${MIN_YEAR}-06`);
  });
});

describe("shiftMonthKey", () => {
  it("steps across year boundaries", () => {
    expect(shiftMonthKey("2025-12", 1)).toBe("2026-01");
    expect(shiftMonthKey("2025-01", -1)).toBe("2024-12");
    expect(shiftMonthKey("2025-06", 0)).toBe("2025-06");
  });
  it("returns null past the supported years or for a bad key", () => {
    expect(shiftMonthKey(`${MIN_YEAR}-01`, -1)).toBeNull();
    expect(shiftMonthKey(`${MAX_YEAR}-12`, 1)).toBeNull();
    expect(shiftMonthKey("nope", 1)).toBeNull();
  });
});

describe("compareHref", () => {
  it("adds compare and keeps the main month", () => {
    expect(compareHref("year=2026&month=3", "2025-03")).toBe("/?year=2026&month=3&compare=2025-03");
  });
  it("replaces an existing compare value", () => {
    expect(compareHref("year=2026&month=3&compare=2025-03", "2024-11")).toBe("/?year=2026&month=3&compare=2024-11");
  });
  it("removes compare on close and returns to / when nothing is left", () => {
    expect(compareHref("year=2026&month=3&compare=2025-03", null)).toBe("/?year=2026&month=3");
    expect(compareHref("compare=2025-03", null)).toBe("/");
  });
});

describe("withCompare", () => {
  it("leaves hrefs alone when compare is closed", () => {
    expect(withCompare("/?year=2026&month=4", null)).toBe("/?year=2026&month=4");
    expect(withCompare("/", null)).toBe("/");
  });
  it("preserves compare through month navigation and Today", () => {
    expect(withCompare("/?year=2026&month=4", "2025-04")).toBe("/?year=2026&month=4&compare=2025-04");
    expect(withCompare("/", "2025-04")).toBe("/?compare=2025-04");
  });
});
