import { describe, expect, it } from "vitest";
import { holidayBaseName, isOffInLieu, isPublicHoliday } from "../publicHoliday";
import type { HolidayType } from "../types";

const h = (name: string, type: HolidayType) => ({ name, type });

describe("isPublicHoliday", () => {
  it("is true for SG public holiday types, including provisional", () => {
    expect(isPublicHoliday(h("Hari Raya Puasa", "National (SG Public Holiday)"))).toBe(true);
    expect(isPublicHoliday(h("Deepavali", "National (SG Public Holiday, provisional)"))).toBe(true);
  });
  it("is false for observances and other types", () => {
    expect(isPublicHoliday(h("Teachers' Day", "National (SG Observance)"))).toBe(false);
    expect(isPublicHoliday(h("Term 1 starts", "School Schedule"))).toBe(false);
    expect(isPublicHoliday(h("Mother's Day", "International Observance"))).toBe(false);
    expect(isPublicHoliday(h("Good Friday", "Church Observance"))).toBe(false);
    expect(isPublicHoliday(h("Custom", "Custom"))).toBe(false);
  });
});

describe("isOffInLieu", () => {
  it("detects the suffix on a public holiday, case-insensitively", () => {
    expect(isOffInLieu(h("Hari Raya Puasa (Off in lieu)", "National (SG Public Holiday)"))).toBe(true);
    expect(isOffInLieu(h("Christmas Day (off in lieu) ", "National (SG Public Holiday)"))).toBe(true);
  });
  it("accepts suffix variants on public-holiday rows", () => {
    for (const n of ["Vesak Day (Off-in-lieu)", "National Day (In-Lieu)", "Deepavali (In lieu)", "Christmas Day (Observed)", "Vesak Day (OFF IN LIEU)"]) {
      expect(isOffInLieu(h(n, "National (SG Public Holiday)"))).toBe(true);
    }
    expect(isOffInLieu(h("Deepavali (In-Lieu)", "National (SG Public Holiday, provisional)"))).toBe(true);
    expect(holidayBaseName(h("National Day (In-Lieu)", "National (SG Public Holiday)"))).toBe("National Day");
  });
  it("does not treat school rows as public in-lieu", () => {
    const row = h("School Day Off-in-Lieu (Hari Raya Puasa)", "School Schedule");
    expect(isPublicHoliday(row)).toBe(false);
    expect(isOffInLieu(row)).toBe(false);
    expect(isOffInLieu(h("Term break (In-Lieu)", "School Schedule"))).toBe(false);
  });
  it("is false without the suffix or for non-public types", () => {
    expect(isOffInLieu(h("Hari Raya Puasa", "National (SG Public Holiday)"))).toBe(false);
    expect(isOffInLieu(h("Off in lieu of work (note)", "National (SG Public Holiday)"))).toBe(false);
    expect(isOffInLieu(h("X (Off in lieu)", "Church Observance"))).toBe(false);
  });
});

describe("holidayBaseName", () => {
  it("strips the suffix only for off-in-lieu rows", () => {
    expect(holidayBaseName(h("Hari Raya Puasa (Off in lieu)", "National (SG Public Holiday)"))).toBe("Hari Raya Puasa");
    expect(holidayBaseName(h("Deepavali", "National (SG Public Holiday)"))).toBe("Deepavali");
    expect(holidayBaseName(h("X (Off in lieu)", "Custom"))).toBe("X (Off in lieu)");
  });
});
