import { describe, it, expect } from "vitest";
import { buildIcsCalendar } from "../icsExport";
import type { EventRow } from "../types";

// A pasted carriage return or CRLF in a title/location must not start a new ICS
// line (which could inject properties into an outsider's calendar app).
describe("ICS text escaping", () => {
  const base = {
    id: "00000000-0000-0000-0000-000000000001",
    name: "Camp\r\nURL:http://evil.example",
    event_date: "2027-03-01",
    end_date: null,
    event_time: null,
    end_time: null,
    level: "Churchwide",
    recurring: "None",
    repeat_until: null,
    notes: "n",
    location: "Hall\rATTENDEE:mailto:x@evil.example",
  } as unknown as EventRow;

  for (const publicView of [true, false]) {
    it(`never emits an injected line (publicView=${publicView})`, () => {
      const ics = buildIcsCalendar([base], [], [], { publicView });
      const lines = ics.split("\r\n");
      expect(lines.some((l) => l.startsWith("URL:"))).toBe(false);
      expect(lines.some((l) => l.startsWith("ATTENDEE"))).toBe(false);
      expect(ics).not.toMatch(/\r(?!\n)/);
    });
  }
});
