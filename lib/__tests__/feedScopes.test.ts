import { describe, expect, it } from "vitest";
import { FEED_IDS, feedIcsOptions, feedIncludesCategory, feedIncludesEvent, isTgWithoutGroup, reachesGroupCalendars, type FeedId } from "../feedScopes";
import { buildIcsCalendar } from "../icsExport";
import { makeEvent } from "./fixtures";

const TG: FeedId[] = ["adults", "uni", "poly", "youth"];
const feedsFor = (cat: string) => FEED_IDS.filter((f) => feedIncludesCategory(f, cat));

describe("feedIncludesCategory", () => {
  it("puts Churchwide and Gathering in all five feeds", () => {
    expect(feedsFor("Churchwide")).toEqual(FEED_IDS);
    expect(feedsFor("Gathering")).toEqual(FEED_IDS);
  });
  it("maps each group's own categories to its feed (and all) only", () => {
    expect(feedsFor("Youth")).toEqual(["all", "youth"]);
    expect(feedsFor("Poly")).toEqual(["all", "poly"]);
    expect(feedsFor("Uni")).toEqual(["all", "uni"]);
    expect(feedsFor("Adults")).toEqual(["all", "adults"]);
    expect(feedsFor("Youth TG")).toEqual(["all", "youth"]);
    expect(feedsFor("  uni   tg ")).toEqual(["all", "uni"]);
  });
  it("leaves the other real categories out of the TG feeds", () => {
    for (const c of ["COW/Thirdspace", "TG", "Tertiary", "Youth Camp for Adults", "Youthful", ""]) {
      expect(feedsFor(c)).toEqual(["all"]);
    }
    expect(feedIncludesCategory("youth", null)).toBe(false);
    expect(feedIncludesCategory("all", undefined)).toBe(true);
  });
});

describe("feedIncludesEvent", () => {
  it("takes a generic TG event only into the feeds ticked in Pastoral Focus", () => {
    const e = makeEvent({ event_date: "2026-03-01", level: "TG", pastoral_youth: true, pastoral_uni: true });
    expect(FEED_IDS.filter((f) => feedIncludesEvent(f, e))).toEqual(["all", "uni", "youth"]);
    expect(FEED_IDS.filter((f) => feedIncludesEvent(f, { ...e, pastoral_youth: false, pastoral_uni: false }))).toEqual(["all"]);
  });
  it("does not use Pastoral Focus on other categories", () => {
    const e = makeEvent({ event_date: "2026-03-01", level: "COW/Thirdspace", pastoral_youth: true });
    expect(feedIncludesEvent("youth", e)).toBe(false);
  });
});

describe("feed ICS output", () => {
  const e = { ...makeEvent({ event_date: "2026-03-01", level: "Youth", name: "Youth Night" }), notes: "TOP-SECRET-NOTE", owner: "Secret Owner", is_major: true, location: "Hall A" };
  it("TG feeds carry title, time and location but nothing internal", () => {
    const ics = buildIcsCalendar([e], [], [], feedIcsOptions("youth"));
    expect(ics).toContain("SUMMARY:Youth Night");
    expect(ics).toContain("LOCATION:Hall A");
    expect(ics).toContain("X-WR-CALNAME:TEVO Youth");
    expect(ics).toContain(`UID:${e.id}@evo-events-calendar-youth`);
    expect(ics).not.toMatch(/TOP-SECRET|Secret Owner|DESCRIPTION:(?!Reminder)/);
  });
  it("the all feed keeps notes and its original UID", () => {
    const ics = buildIcsCalendar([e], [], [], feedIcsOptions("all"));
    expect(ics).toContain("DESCRIPTION:TOP-SECRET-NOTE");
    expect(ics).toContain("X-WR-CALNAME:TEAMTEVO");
    expect(ics).toContain(`UID:${e.id}@evo-events-calendar\r\n`);
  });
  it("every feed has a distinct calendar name and id", () => {
    expect(new Set(FEED_IDS.map((f) => feedIcsOptions(f).calName)).size).toBe(5);
    expect(new Set(FEED_IDS.map((f) => feedIcsOptions(f).relCalId)).size).toBe(5);
    expect(TG.every((f) => feedIcsOptions(f).publicView)).toBe(true);
  });
});

describe("isTgWithoutGroup / reachesGroupCalendars", () => {
  const e = (level: string, o: Record<string, boolean> = {}) => makeEvent({ event_date: "2026-10-04", level, ...o });
  it("flags a generic TG event with no group ticked", () => {
    expect(isTgWithoutGroup(e("TG"))).toBe(true);
    expect(isTgWithoutGroup(e(" tg "))).toBe(true);
    expect(reachesGroupCalendars(e("TG"))).toBe(false);
  });
  it("does not flag once any group is ticked", () => {
    expect(isTgWithoutGroup(e("TG", { pastoral_poly: true }))).toBe(false);
    expect(reachesGroupCalendars(e("TG", { pastoral_poly: true }))).toBe(true);
  });
  it("only the generic TG category is flagged", () => {
    expect(isTgWithoutGroup(e("Youth"))).toBe(false);
    expect(isTgWithoutGroup(e("Churchwide"))).toBe(false);
  });
  it("shared and group categories reach the group calendars; others do not", () => {
    expect(reachesGroupCalendars(e("Churchwide"))).toBe(true);
    expect(reachesGroupCalendars(e("Gathering"))).toBe(true);
    expect(reachesGroupCalendars(e("Youth"))).toBe(true);
    expect(reachesGroupCalendars(e("Staff Retreat"))).toBe(false);
  });
});
