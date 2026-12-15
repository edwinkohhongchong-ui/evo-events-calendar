import { describe, expect, it } from "vitest";
import { MAX_COMMENT_LENGTH, checkCommentEdit, isCommentEdited } from "../noteCommentEdit";

describe("checkCommentEdit", () => {
  it("trims and accepts a changed body", () => {
    expect(checkCommentEdit("  new text \n", "old")).toEqual({ ok: true, text: "new text" });
  });
  it("rejects empty or whitespace-only", () => {
    expect(checkCommentEdit("   ", "old")).toEqual({ ok: false, reason: "empty" });
  });
  it("rejects unchanged, ignoring surrounding whitespace", () => {
    expect(checkCommentEdit(" same ", "same")).toEqual({ ok: false, reason: "unchanged" });
  });
  it("enforces the create max length", () => {
    expect(checkCommentEdit("a".repeat(MAX_COMMENT_LENGTH), "old").ok).toBe(true);
    expect(checkCommentEdit("a".repeat(MAX_COMMENT_LENGTH + 1), "old")).toEqual({ ok: false, reason: "too_long" });
  });
  it("rejects non-strings", () => {
    expect(checkCommentEdit(42, "old")).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("isCommentEdited", () => {
  const created = "2026-12-15T10:00:00.000Z";
  it("is false when updated_at is missing or within the grace window", () => {
    expect(isCommentEdited({ created_at: created })).toBe(false);
    expect(isCommentEdited({ created_at: created, updated_at: "2026-12-15T10:00:00.500Z" })).toBe(false);
  });
  it("is true when updated_at trails created_at by more than the grace window", () => {
    expect(isCommentEdited({ created_at: created, updated_at: "2026-12-15T10:05:00.000Z" })).toBe(true);
  });
  it("is false on unparsable dates", () => {
    expect(isCommentEdited({ created_at: "x", updated_at: "y" })).toBe(false);
  });
});
