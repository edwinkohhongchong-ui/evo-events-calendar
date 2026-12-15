import { addDays } from "date-fns";
import { parseDateStr, toDateStr } from "./dates";
import { computeSpanDays } from "./eventSpan";
import { EventRow, ExceptionRow, OverrideRow } from "./types";
import { withOccurrenceGathering } from "./preacherOverride";

// Singapore has been a fixed UTC+8 with no DST since 1982 — a single
// STANDARD component covers every date this app will ever export.
const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:Asia/Singapore",
  "BEGIN:STANDARD",
  "DTSTART:19700101T000000",
  "TZOFFSETFROM:+0800",
  "TZOFFSETTO:+0800",
  "TZNAME:+08",
  "END:STANDARD",
  "END:VTIMEZONE",
];

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

function icsDate(dateStr: string): string {
  return dateStr.replace(/-/g, "");
}

function icsDateTime(dateStr: string, timeStr: string): string {
  const [hh, mm, ss] = timeStr.split(":");
  return `${icsDate(dateStr)}T${hh}${mm}${(ss ?? "00").padStart(2, "0")}`;
}

// UNTIL must be UTC when DTSTART carries a TZID (RFC 5545) — 23:59:59 SGT
// is 15:59:59 UTC the same calendar date, since Singapore is a fixed +08:00.
function icsUntilUtc(dateStr: string, hasTime: boolean): string {
  return hasTime ? `${icsDate(dateStr)}T155959Z` : icsDate(dateStr);
}

function dtStartEnd(
  startDate: string,
  endDate: string,
  startTime: string | null,
  endTime: string | null
): string[] {
  if (startTime) {
    const effectiveEndTime = endTime ?? startTime;
    return [
      `DTSTART;TZID=Asia/Singapore:${icsDateTime(startDate, startTime)}`,
      `DTEND;TZID=Asia/Singapore:${icsDateTime(endDate, effectiveEndTime)}`,
    ];
  }
  // All-day: DTEND is exclusive per RFC 5545, so a single-day event's end is
  // the next calendar day, not the same day repeated.
  const exclusiveEnd = toDateStr(addDays(parseDateStr(endDate), 1));
  return [`DTSTART;VALUE=DATE:${icsDate(startDate)}`, `DTEND;VALUE=DATE:${icsDate(exclusiveEnd)}`];
}

// Simple, uniform default alarm applied to every exported event: a 30-minute-
// before reminder. Apple/Google Calendar both render VALARM on import.
const VALARM = ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Reminder", "TRIGGER:-PT30M", "END:VALARM"];

function dtStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(
    now.getUTCHours()
  )}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
}

export interface IcsOptions {
  calName?: string;
  prodId?: string;
  // Stable per event, so a refresh updates an event instead of duplicating it.
  uidDomain?: string;
  // Stable calendar identity; omitted from the header when empty.
  relCalId?: string;
  // Participant-safe output for feeds shared with outsiders: no internal notes
  // (DESCRIPTION), and the event's location is included instead.
  publicView?: boolean;
}

const DEFAULT_OPTIONS: Required<IcsOptions> = {
  calName: "+EVO Events",
  prodId: "-//+EVO Events Calendar//EN",
  uidDomain: "evo-events-calendar",
  relCalId: "",
  publicView: false,
};

function textFields(event: EventRow, o: Required<IcsOptions>): string[] {
  const lines = [`SUMMARY:${escapeIcsText(event.name)}`];
  if (o.publicView) {
    if (event.location) lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  } else if (event.notes) {
    lines.push(`DESCRIPTION:${escapeIcsText(event.notes)}`);
  }
  return lines;
}

// The recurring series itself — occurrences that were individually moved,
// retimed, resized, or detached are excluded here (EXDATE) and re-emitted
// as their own standalone VEVENTs below, rather than using RECURRENCE-ID
// overrides (simpler, and calendar clients handle plain VEVENTs uniformly).
function buildSeriesEvent(event: EventRow, excludedDates: string[], o: Required<IcsOptions>): string[] {
  const hasTime = !!event.event_time;
  const spanDays = computeSpanDays(event);
  const naturalEnd = toDateStr(addDays(parseDateStr(event.event_date), spanDays));

  const lines: string[] = ["BEGIN:VEVENT", `UID:${event.id}@${o.uidDomain}`, `DTSTAMP:${dtStamp()}`];
  lines.push(...dtStartEnd(event.event_date, naturalEnd, event.event_time, event.end_time));
  lines.push(...textFields(event, o));

  if (event.recurring !== "None") {
    let rrule = `FREQ=${event.recurring.toUpperCase()}`;
    if (event.repeat_until) rrule += `;UNTIL=${icsUntilUtc(event.repeat_until, hasTime)}`;
    lines.push(`RRULE:${rrule}`);

    if (excludedDates.length > 0) {
      const values = excludedDates
        .map((d) => (hasTime ? icsDateTime(d, event.event_time!) : icsDate(d)))
        .join(",");
      lines.push(hasTime ? `EXDATE;TZID=Asia/Singapore:${values}` : `EXDATE;VALUE=DATE:${values}`);
    }
  }

  lines.push(...VALARM);
  lines.push("END:VEVENT");
  return lines;
}

// One moved/retimed/resized occurrence, exported as its own one-off event.
function buildOverrideEvent(event: EventRow, override: OverrideRow, o: Required<IcsOptions>): string[] {
  const effectiveTime = override.new_time ?? event.event_time;
  const naturalSpanDays = computeSpanDays(event);
  const effectiveEnd =
    override.new_end_date ?? toDateStr(addDays(parseDateStr(override.new_date), naturalSpanDays));

  const lines: string[] = [
    "BEGIN:VEVENT",
    `UID:${event.id}-${override.original_date}@${o.uidDomain}`,
    `DTSTAMP:${dtStamp()}`,
  ];
  lines.push(...dtStartEnd(override.new_date, effectiveEnd, effectiveTime, event.end_time));
  lines.push(...textFields(withOccurrenceGathering(event, override), o));
  lines.push(...VALARM);
  lines.push("END:VEVENT");
  return lines;
}

// Builds a complete .ics file for every event in the calendar — recurring
// series as RRULEs (with EXDATE for excepted/overridden occurrences),
// one-off events plainly, and moved/retimed/resized occurrences as their
// own standalone events. Apple Calendar and Google Calendar both import
// this format directly.
export function buildIcsCalendar(
  events: EventRow[],
  overrides: OverrideRow[],
  exceptions: ExceptionRow[],
  options: IcsOptions = {}
): string {
  const o: Required<IcsOptions> = { ...DEFAULT_OPTIONS, ...options };
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${o.prodId}`,
    "CALSCALE:GREGORIAN",
    // Name shown in Apple/Google Calendar, plus a hint to refresh hourly
    // (clients may ignore the hint; Apple's own setting wins).
    `X-WR-CALNAME:${escapeIcsText(o.calName)}`,
    ...(o.relCalId ? [`X-WR-RELCALID:${o.relCalId}`] : []),
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...VTIMEZONE,
  ];

  for (const event of events) {
    const eventOverrides = overrides.filter((o) => o.event_id === event.id);
    const eventExceptions = exceptions.filter((ex) => ex.event_id === event.id);
    const excludedDates = Array.from(
      new Set([...eventExceptions.map((ex) => ex.original_date), ...eventOverrides.map((o) => o.original_date)])
    );

    lines.push(...buildSeriesEvent(event, excludedDates, o));
    for (const override of eventOverrides) {
      lines.push(...buildOverrideEvent(event, override, o));
    }
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
