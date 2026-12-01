import { describe, expect, it } from "vitest";
import { makeEvent, makeOcc } from "./fixtures";
import { planTruncateFollowing } from "../seriesTruncate";
import { deleteHideKey, withoutDeleted } from "../eventDelete";
import { planRestore } from "../undo/order";
import { assertRestorable } from "../undo/restoreRows";
import type { AffectedRow } from "../undo/types";

const o = (id: string, original_date: string) => ({ id, original_date });

describe("planTruncateFollowing", () => {
  it("ends a weekly series the occurrence before the clicked one", () => {
    const ev = makeEvent({ event_date: "2026-03-01", recurring: "Weekly" });
    expect(planTruncateFollowing(ev, "2026-03-15", [], [])).toEqual({
      kind: "truncate", repeatUntil: "2026-03-08", overrideIds: [], exceptionIds: [],
    });
  });

  it("treats the first occurrence as a whole-series delete", () => {
    const ev = makeEvent({ event_date: "2026-03-01", recurring: "Monthly" });
    expect(planTruncateFollowing(ev, "2026-03-01", [], [])).toEqual({ kind: "wholeSeries" });
  });

  it("uses the second occurrence's predecessor, the first", () => {
    const ev = makeEvent({ event_date: "2026-03-01", recurring: "Weekly" });
    expect(planTruncateFollowing(ev, "2026-03-08", [], [])).toMatchObject({ kind: "truncate", repeatUntil: "2026-03-01" });
  });

  it("keeps month-end clamping right for monthly series", () => {
    const ev = makeEvent({ event_date: "2026-01-31", recurring: "Monthly" });
    // Jan 31, Feb 28, Mar 31, Apr 30: deleting from Apr 30 ends at Mar 31, from Mar 31 ends at Feb 28.
    expect(planTruncateFollowing(ev, "2026-04-30", [], [])).toMatchObject({ repeatUntil: "2026-03-31" });
    expect(planTruncateFollowing(ev, "2026-03-31", [], [])).toMatchObject({ repeatUntil: "2026-02-28" });
  });

  it("handles yearly series including Feb 29", () => {
    const ev = makeEvent({ event_date: "2024-02-29", recurring: "Yearly" });
    expect(planTruncateFollowing(ev, "2026-02-28", [], [])).toMatchObject({ repeatUntil: "2025-02-28" });
    expect(planTruncateFollowing(ev, "2025-02-28", [], [])).toMatchObject({ repeatUntil: "2024-02-29" });
  });

  it("rejects a date that is not an occurrence, a date past repeat_until, and a one-off", () => {
    const weekly = makeEvent({ event_date: "2026-03-01", recurring: "Weekly", repeat_until: "2026-04-05" });
    expect(planTruncateFollowing(weekly, "2026-03-04", [], []).kind).toBe("error");
    expect(planTruncateFollowing(weekly, "2026-04-12", [], []).kind).toBe("error");
    expect(planTruncateFollowing(makeEvent({ event_date: "2026-03-01" }), "2026-03-01", [], []).kind).toBe("error");
  });

  it("shortens a series that already has a later repeat_until, and still allows its last date", () => {
    const ev = makeEvent({ event_date: "2026-03-01", recurring: "Weekly", repeat_until: "2026-04-05" });
    expect(planTruncateFollowing(ev, "2026-03-22", [], [])).toMatchObject({ repeatUntil: "2026-03-15" });
    expect(planTruncateFollowing(ev, "2026-04-05", [], [])).toMatchObject({ repeatUntil: "2026-03-29" });
  });

  it("removes overrides and exceptions keyed on or after the clicked date, keeps earlier ones", () => {
    const ev = makeEvent({ event_date: "2026-03-01", recurring: "Weekly" });
    const plan = planTruncateFollowing(
      ev, "2026-03-15",
      [o("ov-early", "2026-03-08"), o("ov-same", "2026-03-15"), o("ov-late", "2026-03-22")],
      [o("ex-early", "2026-03-01"), o("ex-same", "2026-03-15"), o("ex-late", "2026-03-29")]
    );
    expect(plan).toMatchObject({ overrideIds: ["ov-same", "ov-late"], exceptionIds: ["ex-same", "ex-late"] });
  });
});

describe("optimistic hiding of 'this and following'", () => {
  const ev = makeEvent({ id: "a", event_date: "2026-03-01", recurring: "Weekly" });
  const other = makeEvent({ id: "b", event_date: "2026-03-01", recurring: "Weekly" });
  const occs = ["2026-03-01", "2026-03-08", "2026-03-15", "2026-03-22"].flatMap((d) => [makeOcc(ev, d), makeOcc(other, d)]);

  it("hides the clicked date and later ones of that event only", () => {
    const hidden = new Set([deleteHideKey({ scope: "following", event: ev, originalDate: "2026-03-15" })]);
    const left = withoutDeleted(occs, hidden).map((x) => x.event.id + x.originalDate);
    expect(left).toEqual(["a2026-03-01", "b2026-03-01", "a2026-03-08", "b2026-03-08", "b2026-03-15", "b2026-03-22"]);
  });

  it("keys an overridden occurrence by its original date, not where it is shown", () => {
    const moved = { ...makeOcc(ev, "2026-03-20"), originalDate: "2026-03-08", isOverridden: true };
    const hidden = new Set([deleteHideKey({ scope: "following", event: ev, originalDate: "2026-03-15" })]);
    expect(withoutDeleted([moved], hidden)).toHaveLength(1);
  });
});

describe("Undo round trip", () => {
  const before = makeEvent({ id: "e1", event_date: "2026-03-01", recurring: "Weekly" }) as unknown as Record<string, unknown>;
  const ovRow = { id: "ov1", event_id: "e1", original_date: "2026-03-22", new_date: "2026-03-23", new_time: null, new_end_date: null, created_at: "x" };
  const exRow = { id: "ex1", event_id: "e1", original_date: "2026-03-29" };
  const affected = [
    { table: "events", id: "e1", before, after: { ...before, repeat_until: "2026-03-08" } },
    { table: "event_overrides", id: "ov1", before: ovRow, after: null },
    { table: "event_exceptions", id: "ex1", before: exRow, after: null },
  ] as AffectedRow[];

  it("undo restores the series end and re-inserts the removed rows, all allowed", () => {
    const ops = planRestore(affected, "before");
    expect(() => assertRestorable(ops)).not.toThrow();
    expect(ops[0]).toMatchObject({ table: "events", id: "e1" });
    expect((ops[0].row as Record<string, unknown>).repeat_until).toBeNull();
    expect(ops.slice(1).map((x) => x.id).sort()).toEqual(["ex1", "ov1"]);
  });

  it("redo re-applies the end date and removes the rows again", () => {
    const ops = planRestore(affected, "after");
    expect(() => assertRestorable(ops)).not.toThrow();
    expect((ops[0].row as Record<string, unknown>).repeat_until).toBe("2026-03-08");
    expect(ops.slice(1).every((x) => x.row === null)).toBe(true);
  });
});
