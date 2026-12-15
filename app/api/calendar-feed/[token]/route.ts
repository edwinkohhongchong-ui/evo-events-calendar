import { NextRequest, NextResponse } from "next/server";
import { readAll } from "@/lib/readAll";
import { buildIcsCalendar } from "@/lib/icsExport";
import { EventRow, ExceptionRow, OverrideRow } from "@/lib/types";
import { normaliseFeedToken, resolveFeed } from "@/lib/feedToken";
import { feedIcsOptions, feedIncludesEvent } from "@/lib/feedScopes";

export const dynamic = "force-dynamic";

// Live "subscribe" feeds for Apple/Google Calendar to auto-refresh from,
// as opposed to the one-time authenticated download at /api/export/ics.
// A calendar app can't hold the passcode cookie, so this route skips the
// session check in middleware.ts (it is listed in PUBLIC_PREFIXES) and instead
// gates access on a long random token baked into the URL path itself —
// e.g. https://<domain>/api/calendar-feed/<64-char-hex-token>.ics
//
// Five independent tokens, one per feed (see lib/feedScopes.ts): the token
// selects which events the feed carries. The [token] segment includes the
// trailing ".ics", which is stripped before comparing.
export async function GET(_request: NextRequest, { params }: { params: { token: string } }) {
  const supplied = normaliseFeedToken(params.token.endsWith(".ics") ? params.token.slice(0, -4) : params.token);
  const { feed, report } = resolveFeed(supplied, process.env);

  // 404 (not 403) on any mismatch — a 403 would confirm the route pattern
  // exists at all to someone probing for it. Logs name env vars, never values.
  if (!feed) {
    console.error(
      `calendar feed refused: link token (${supplied.length} characters) matches no usable feed token.${
        report.problems.length ? ` Setup problems: ${report.problems.join("; ")}.` : ""
      }`
    );
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let eventsRows: EventRow[], overrideRows: OverrideRow[], exceptionRows: ExceptionRow[];
  try {
    [eventsRows, overrideRows, exceptionRows] = await Promise.all([
      readAll<EventRow>("events"),
      readAll<OverrideRow>("event_overrides"),
      readAll<ExceptionRow>("event_exceptions"),
    ]);
  } catch {
    // readAll already logged the driver detail; a partial calendar must never be served.
    return NextResponse.json({ error: "Couldn't load the calendar. Please try again." }, { status: 500 });
  }

  const ics = buildIcsCalendar(
    eventsRows.filter((e) => feedIncludesEvent(feed, e)),
    overrideRows,
    exceptionRows,
    feedIcsOptions(feed)
  );

  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, max-age=60",
    },
  });
}
