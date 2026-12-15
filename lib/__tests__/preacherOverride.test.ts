import { describe, it, expect } from "vitest";
import { applyOverrides } from "../overrides";
import { expandEvents } from "../recurrence";
import { parseDateStr } from "../dates";
import { buildIcsCalendar } from "../icsExport";
import { autoGatheringName, effectivePreacher, isSeriesOccurrenceDate, planGatheringOverride, withOccurrenceGathering } from "../preacherOverride";
import { OverrideRow } from "../types";
import { makeEvent } from "./fixtures";

const ov = (p: Partial<OverrideRow>): OverrideRow => ({
  id: "o1", event_id: "evt-1", original_date: "2026-10-11", new_date: "2026-10-11",
  new_time: null, new_end_date: null, created_at: "", ...p,
});

const series = makeEvent({
  event_date: "2026-10-04", recurring: "Weekly", event_type: "Gathering", gathering_type: "Gathering",
  preacher_name: "Alice", name: "Gathering with Alice",
});

describe("effectivePreacher", () => {
  it("override wins, null inherits, empty clears", () => {
    expect(effectivePreacher("Alice", "Bob")).toBe("Bob");
    expect(effectivePreacher("Alice", null)).toBe("Alice");
    expect(effectivePreacher("Alice", undefined)).toBe("Alice");
    expect(effectivePreacher("Alice", "")).toBeNull();
    expect(effectivePreacher("Alice", "  ")).toBeNull();
  });
});

describe("withOccurrenceGathering", () => {
  it("rebuilds the auto name for the override preacher", () => {
    const e = withOccurrenceGathering(series, { preacher_name: "Bob" });
    expect(e.preacher_name).toBe("Bob");
    expect(e.name).toBe("Gathering with Bob");
  });
  it("clearing drops the 'with' part", () => {
    const e = withOccurrenceGathering(series, { preacher_name: "" });
    expect(e.preacher_name).toBeNull();
    expect(e.name).toBe("Gathering");
  });
  it("leaves a hand-typed name alone", () => {
    const e = withOccurrenceGathering({ ...series, name: "Easter Sunday" }, { preacher_name: "Bob" });
    expect(e.name).toBe("Easter Sunday");
    expect(e.preacher_name).toBe("Bob");
  });
  it("null/undefined returns the same event", () => {
    expect(withOccurrenceGathering(series, null)).toBe(series);
    expect(withOccurrenceGathering(series, undefined)).toBe(series);
  });
  it("autoGatheringName handles blank", () => {
    expect(autoGatheringName("YTH Gathering", " ")).toBe("YTH Gathering");
  });
});

describe("applyOverrides with a preacher override", () => {
  const byId = new Map([[series.id, series]]);
  const occs = expandEvents([series], parseDateStr("2026-10-01"), parseDateStr("2026-10-31"));
  const apply = (o: OverrideRow) => applyOverrides(occs, [o], byId, "2026-10-01", "2026-10-31");

  it("applies to that date only and is not flagged moved", () => {
    const r = apply(ov({ preacher_name: "Bob" }));
    const hit = r.find((o) => o.originalDate === "2026-10-11")!;
    expect(hit.event.preacher_name).toBe("Bob");
    expect(hit.event.name).toBe("Gathering with Bob");
    expect(hit.isOverridden).toBe(false);
    expect(hit.occurrenceDate).toBe("2026-10-11");
    const other = r.find((o) => o.originalDate === "2026-10-18")!;
    expect(other.event.preacher_name).toBe("Alice");
    expect(r).toHaveLength(occs.length);
  });
  it("null inherits and empty clears", () => {
    expect(apply(ov({ preacher_name: null })).find((o) => o.originalDate === "2026-10-11")!.event.preacher_name).toBe("Alice");
    expect(apply(ov({ preacher_name: "" })).find((o) => o.originalDate === "2026-10-11")!.event.preacher_name).toBeNull();
  });
  it("keeps the move flag when the date also moved, and carries the preacher", () => {
    const hit = apply(ov({ new_date: "2026-10-12", preacher_name: "Bob" })).find((o) => o.originalDate === "2026-10-11")!;
    expect(hit.isOverridden).toBe(true);
    expect(hit.event.preacher_name).toBe("Bob");
  });
});

describe("gathering type override", () => {
  it("rebuilds the auto name for the override type, keeping the series preacher", () => {
    const e = withOccurrenceGathering(series, { gathering_type: "YTH Gathering" });
    expect(e.gathering_type).toBe("YTH Gathering");
    expect(e.name).toBe("YTH Gathering with Alice");
    expect(e.preacher_name).toBe("Alice");
  });
  it("type and preacher together", () => {
    expect(withOccurrenceGathering(series, { gathering_type: "Easter/XMAS", preacher_name: "Bob" }).name).toBe("Easter/XMAS with Bob");
  });
  it("applyOverrides carries the type to that date only", () => {
    const occs = expandEvents([series], parseDateStr("2026-10-01"), parseDateStr("2026-10-31"));
    const r = applyOverrides(occs, [ov({ gathering_type: "YTH Gathering" })], new Map([[series.id, series]]), "2026-10-01", "2026-10-31");
    expect(r.find((o) => o.originalDate === "2026-10-11")!.event.gathering_type).toBe("YTH Gathering");
    expect(r.find((o) => o.originalDate === "2026-10-18")!.event.gathering_type).toBe("Gathering");
  });
});

describe("planGatheringOverride", () => {
  const plain = { original_date: "d", new_date: "d", new_time: null, new_end_date: null };
  const ser = { preacher_name: "Alice", gathering_type: "Gathering" as const };
  const none = { preacher_name: null, gathering_type: null };
  it("no row + same as series -> nothing", () => {
    expect(planGatheringOverride(null, ser, { preacher: " Alice ", type: "Gathering" })).toEqual({ kind: "none" });
    expect(planGatheringOverride(null, { preacher_name: null, gathering_type: null }, { preacher: "", type: null })).toEqual({ kind: "none" });
  });
  it("no row + different -> insert; empty over a series preacher -> ''", () => {
    expect(planGatheringOverride(null, ser, { preacher: "Bob", type: "Gathering" })).toEqual({ kind: "insert", ...none, preacher_name: "Bob" });
    expect(planGatheringOverride(null, ser, { preacher: "", type: "Gathering" })).toEqual({ kind: "insert", ...none, preacher_name: "" });
    expect(planGatheringOverride(null, ser, { preacher: "Alice", type: "YTH Gathering" })).toEqual({ kind: "insert", ...none, gathering_type: "YTH Gathering" });
  });
  it("row + different -> update", () => {
    expect(planGatheringOverride({ ...plain }, ser, { preacher: "Cara", type: "Gathering" })).toEqual({ kind: "update", ...none, preacher_name: "Cara" });
  });
  it("row + back to series -> delete when nothing else deviates, else null both", () => {
    expect(planGatheringOverride({ ...plain }, ser, { preacher: "Alice", type: "Gathering" })).toEqual({ kind: "delete" });
    expect(planGatheringOverride({ ...plain, new_date: "e" }, ser, { preacher: "Alice", type: "Gathering" })).toEqual({ kind: "update", ...none });
    expect(planGatheringOverride({ ...plain, new_time: "10:00:00" }, ser, { preacher: "Alice", type: "Gathering" })).toEqual({ kind: "update", ...none });
  });
});

describe("ICS export", () => {
  it("emits the override preacher in the date's own VEVENT", () => {
    const ics = buildIcsCalendar([series], [ov({ preacher_name: "Bob" })], []);
    expect(ics).toContain("SUMMARY:Gathering with Bob");
    expect(ics).toContain("SUMMARY:Gathering with Alice");
  });
});

describe("isSeriesOccurrenceDate", () => {
  it("accepts a real weekly occurrence", () => {
    expect(isSeriesOccurrenceDate(series, "2026-10-11", new Set())).toBe(true);
    expect(isSeriesOccurrenceDate(series, "2026-10-04", new Set())).toBe(true);
  });
  it("rejects a date off the weekly pattern or before the start", () => {
    expect(isSeriesOccurrenceDate(series, "2026-10-12", new Set())).toBe(false);
    expect(isSeriesOccurrenceDate(series, "2026-09-27", new Set())).toBe(false);
  });
  it("rejects a date pulled out by an exception", () => {
    expect(isSeriesOccurrenceDate(series, "2026-10-11", new Set(["2026-10-11"]))).toBe(false);
  });
  it("rejects a date after repeat_until", () => {
    const ended = makeEvent({ ...series, repeat_until: "2026-10-18" });
    expect(isSeriesOccurrenceDate(ended, "2026-10-18", new Set())).toBe(true);
    expect(isSeriesOccurrenceDate(ended, "2026-10-25", new Set())).toBe(false);
  });
});
