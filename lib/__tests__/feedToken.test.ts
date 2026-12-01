import { describe, it, expect } from "vitest";
import { checkFeedTokens, normaliseFeedToken, resolveFeed } from "../feedToken";

describe("normaliseFeedToken", () => {
  it("trims whitespace and newlines", () => {
    expect(normaliseFeedToken("  abc123\n")).toBe("abc123");
  });
  it("strips one pair of matching surrounding quotes", () => {
    expect(normaliseFeedToken('"abc123"')).toBe("abc123");
    expect(normaliseFeedToken("'abc123'\n")).toBe("abc123");
  });
  it("leaves mismatched or inner quotes alone", () => {
    expect(normaliseFeedToken(`"abc123'`)).toBe(`"abc123'`);
    expect(normaliseFeedToken('ab"c')).toBe('ab"c');
  });
  it("handles undefined and empty", () => {
    expect(normaliseFeedToken(undefined)).toBe("");
    expect(normaliseFeedToken("   ")).toBe("");
    expect(normaliseFeedToken('""')).toBe("");
  });
});

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);

describe("resolveFeed", () => {
  const env = {
    CALENDAR_FEED_TOKEN: A,
    CALENDAR_FEED_TOKEN_ADULTS: B,
    CALENDAR_FEED_TOKEN_YOUTH: C,
  };
  it("maps each token to its own feed", () => {
    expect(resolveFeed(A, env).feed).toBe("all");
    expect(resolveFeed(B, env).feed).toBe("adults");
    expect(resolveFeed(C, env).feed).toBe("youth");
  });
  it("rejects unknown and empty tokens", () => {
    expect(resolveFeed("d".repeat(64), env).feed).toBeNull();
    expect(resolveFeed("", {}).feed).toBeNull();
    expect(resolveFeed("", { CALENDAR_FEED_TOKEN: "" }).feed).toBeNull();
  });
  it("normalises whitespace and quotes in the setting", () => {
    expect(resolveFeed(B, { CALENDAR_FEED_TOKEN_UNI: `"${B}"\n` }).feed).toBe("uni");
  });
  it("disables only an unset or short feed", () => {
    const e = { ...env, CALENDAR_FEED_TOKEN_POLY: "short" };
    expect(resolveFeed("short", e).feed).toBeNull();
    expect(resolveFeed(A, e).feed).toBe("all");
    expect(checkFeedTokens(e).report.status.poly).toBe("too-short");
    expect(checkFeedTokens(e).report.status.uni).toBe("unset");
  });
  it("refuses every feed that shares a token, and names env vars not values", () => {
    const e = { ...env, CALENDAR_FEED_TOKEN_YOUTH: A };
    const r = resolveFeed(A, e);
    expect(r.feed).toBeNull();
    expect(resolveFeed(B, e).feed).toBe("adults");
    const text = r.report.problems.join(" ");
    expect(text).toContain("CALENDAR_FEED_TOKEN_YOUTH");
    expect(text).toContain("CALENDAR_FEED_TOKEN ");
    expect(text).not.toMatch(/a{8}/);
  });
});

describe("token length floors", () => {
  const T24 = "x".repeat(24);
  it("keeps an older all-events token of 20+ characters working", () => {
    expect(resolveFeed(T24, { CALENDAR_FEED_TOKEN: T24 }).feed).toBe("all");
  });
  it("still requires 32+ characters for a group token shared with outsiders", () => {
    expect(resolveFeed(T24, { CALENDAR_FEED_TOKEN_YOUTH: T24 }).feed).toBeNull();
    expect(checkFeedTokens({ CALENDAR_FEED_TOKEN_YOUTH: T24 }).report.status.youth).toBe("too-short");
  });
  it("disables an all-events token under 20 characters", () => {
    expect(resolveFeed("y".repeat(19), { CALENDAR_FEED_TOKEN: "y".repeat(19) }).feed).toBeNull();
  });
});
