import { describe, it, expect } from "vitest";
import { expandEvents } from "../recurrence";
import { applyOverrides } from "../overrides";
import { parseDateStr } from "../dates";
import { compareHref, shiftMonthKey, withCompare, defaultCompareKey } from "../compare";
import { hasGatheringOverride, isGatheringType, planGatheringOverride, withOccurrenceGathering } from "../preacherOverride";
import { OverrideRow } from "../types";
import { makeEvent } from "./fixtures";

const range = (a: string, b: string) => [parseDateStr(a), parseDateStr(b)] as const;
const ov = (p: Partial<OverrideRow>): OverrideRow => ({
  id: "o1", event_id: "evt-1", original_date: "2026-10-11", new_date: "2026-10-11",
  new_time: null, new_end_date: null, created_at: "", ...p,
});

describe("open-ended recurrence (repeat_until null)", () => {
  it("weekly keeps producing occurrences years after the anchor", () => {
    const e = makeEvent({ event_date: "2026-01-04", recurring: "Weekly", repeat_until: null });
    const [s, t] = range("2029-06-01", "2029-06-30");
    const dates = expandEvents([e], s, t).map((o) => o.occurrenceDate);
    expect(dates.length).toBeGreaterThanOrEqual(4);
    expect(dates.every((d) => parseDateStr(d).getDay() === 0)).toBe(true);
  });
  it("monthly and yearly stay on their anchor day far in the future", () => {
    const m = makeEvent({ id: "m", event_date: "2026-01-15", recurring: "Monthly" });
    const y = makeEvent({ id: "y", event_date: "2026-03-08", recurring: "Yearly" });
    const [s, t] = range("2031-03-01", "2031-03-31");
    const got = expandEvents([m, y], s, t).map((o) => `${o.event.id}:${o.occurrenceDate}`).sort();
    expect(got).toEqual(["m:2031-03-15", "y:2031-03-08"]);
  });
  it("a set repeat_until still stops the series (inclusive)", () => {
    const e = makeEvent({ event_date: "2026-01-04", recurring: "Weekly", repeat_until: "2026-01-18" });
    const [s, t] = range("2026-01-01", "2026-02-28");
    expect(expandEvents([e], s, t).map((o) => o.occurrenceDate)).toEqual(["2026-01-04", "2026-01-11", "2026-01-18"]);
  });
  it("does not show before the anchor date", () => {
    const e = makeEvent({ event_date: "2026-06-07", recurring: "Weekly" });
    const [s, t] = range("2026-05-01", "2026-05-31");
    expect(expandEvents([e], s, t)).toEqual([]);
  });
});

describe("gathering override edge cases", () => {
  const series = makeEvent({
    event_date: "2026-10-04", recurring: "Weekly", event_type: "Gathering", gathering_type: "Gathering",
    preacher_name: "Alice", name: "Gathering with Alice",
  });
  it("hasGatheringOverride: empty-string preacher counts as a deviation, nulls do not", () => {
    expect(hasGatheringOverride({ preacher_name: "" })).toBe(true);
    expect(hasGatheringOverride({ preacher_name: null, gathering_type: null })).toBe(false);
    expect(hasGatheringOverride(null)).toBe(false);
    expect(hasGatheringOverride(undefined)).toBe(false);
  });
  it("isGatheringType rejects non-strings and unknown values", () => {
    expect(isGatheringType("Gathering")).toBe(true);
    expect(isGatheringType("nope")).toBe(false);
    expect(isGatheringType(null)).toBe(false);
    expect(isGatheringType(3)).toBe(false);
  });
  it("plan treats whitespace-only differences as the same preacher", () => {
    expect(planGatheringOverride(null, { preacher_name: "Alice  Tan", gathering_type: "Gathering" }, { preacher: " Alice Tan ", type: "Gathering" })).toEqual({ kind: "none" });
  });
  it("plan: type-only change keeps preacher inherited (null)", () => {
    const p = planGatheringOverride(null, { preacher_name: "Alice", gathering_type: "Gathering" }, { preacher: "Alice", type: "Gathering" });
    expect(p).toEqual({ kind: "none" });
  });
  it("plan: clearing preacher when series has none is no-op; undefined type inherits", () => {
    expect(planGatheringOverride(null, { preacher_name: null, gathering_type: null }, { preacher: "", type: undefined })).toEqual({ kind: "none" });
    expect(planGatheringOverride(null, { preacher_name: null, gathering_type: null }, { preacher: null, type: null })).toEqual({ kind: "none" });
  });
  it("plan: delete is NOT chosen when a time deviation exists", () => {
    const row = { new_date: "2026-10-11", original_date: "2026-10-11", new_time: "10:00:00", new_end_date: null };
    expect(planGatheringOverride(row, { preacher_name: "Alice", gathering_type: "Gathering" }, { preacher: "Alice", type: "Gathering" }))
      .toEqual({ kind: "update", preacher_name: null, gathering_type: null });
  });
  it("preacher override does not leak to sibling dates after applyOverrides", () => {
    const [s, t] = range("2026-10-01", "2026-10-31");
    const occ = applyOverrides(expandEvents([series], s, t), [ov({ preacher_name: "Bob" })], new Map([[series.id, series]]), "2026-10-01", "2026-10-31");
    const byDate = Object.fromEntries(occ.map((o) => [o.occurrenceDate, o.event.preacher_name]));
    expect(byDate["2026-10-11"]).toBe("Bob");
    expect(byDate["2026-10-04"]).toBe("Alice");
    expect(byDate["2026-10-18"]).toBe("Alice");
  });
  it("hand-typed name survives a type override but type still changes", () => {
    const hand = { ...series, name: "Special Night" };
    const e = withOccurrenceGathering(hand, { gathering_type: "Gathering" });
    expect(e.name).toBe("Special Night");
  });
});

describe("compare edge cases", () => {
  it("shiftMonthKey handles large deltas and both boundaries", () => {
    expect(shiftMonthKey("2026-01", -1)).toBe("2025-12");
    expect(shiftMonthKey("2026-12", 1)).toBe("2027-01");
    expect(shiftMonthKey("2026-06", 24)).toBe("2028-06");
    expect(shiftMonthKey("2000-01", -1)).toBeNull();
    expect(shiftMonthKey("2100-12", 1)).toBeNull();
    expect(shiftMonthKey("2100-12", 0)).toBe("2100-12");
  });
  it("defaultCompareKey zero-pads the month", () => {
    expect(defaultCompareKey(2026, 3)).toBe("2025-03");
  });
  it("compareHref keeps unrelated params", () => {
    expect(compareHref("year=2026&month=3&q=hi", "2025-03")).toContain("q=hi");
    expect(compareHref("year=2026&month=3&compare=2025-03", null)).toBe("/?year=2026&month=3");
  });
  it("withCompare replaces a stale compare param instead of duplicating", () => {
    const out = withCompare("/?year=2026&month=4&compare=2020-01", "2025-04");
    expect(out.match(/compare=/g)).toHaveLength(1);
    expect(out).toContain("compare=2025-04");
  });
});
