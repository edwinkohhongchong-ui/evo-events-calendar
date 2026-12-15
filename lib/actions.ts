"use server";

import { addDays, subDays } from "date-fns";
import { supabase } from "./supabase";
import { computeEndTime, timeStrToMinutes } from "./timeMath";
import { isValidDateStr, parseDateStr, toDateStr } from "./dates";
import { computeSpanDays } from "./eventSpan";
import { EventRow, EventType, GatheringType, Level, Recurring } from "./types";
import { AffectedRow } from "./undo/types";
import { fetchRow } from "./undo/capture";
import { requireRole } from "./authz";
import { logActivity } from "./activity";
import { runAction } from "./actionResult";
import { EVENT_CONFLICT_MESSAGE } from "./eventConflict";
import { insertEventRow, updateEventRow } from "./rowWrites";
import { pickEventColumns, pickSeriesShiftColumns } from "./pickColumns";
import { planSeriesShift } from "./seriesShift";
import { planTruncateFollowing } from "./seriesTruncate";
import { MAJOR_MIGRATION_HINT, isMissingMajorColumn, withMajor } from "./majorEvent";
import { PREACHER_MIGRATION_HINT, hasGatheringOverride, isGatheringType, isSeriesOccurrenceDate, planGatheringOverride } from "./preacherOverride";
import { OWNER_MIGRATION_HINT, isMissingOwnerColumn, withOwner } from "./owner";

// Optimistic-lock helpers shared by the event writes below. Every
// `expectedUpdatedAt` is optional: omitted, the write is unconditional, exactly
// as before. The token is compared as the PostgREST timestamptz string, the
// same way updateEventImpl does.

// UPDATE on the events row guarded by the token. Returns the updated row. A
// zero-row match with a token means conflict (row still there) or not found;
// without a token it keeps the caller's own generic failure message.
async function updateEventRowGuarded(
  id: string,
  patch: Record<string, unknown>,
  expectedUpdatedAt: string | undefined,
  failMessage: string,
  before: { updated_at?: unknown } | null
): Promise<AffectedRow["after"] & Record<string, unknown>> {
  let query = supabase.from("events").update(patch).eq("id", id);
  if (expectedUpdatedAt) query = query.eq("updated_at", expectedUpdatedAt);
  const { data, error } = await query.select();
  if (error) {
    console.error(error);
    throw new Error(failMessage);
  }
  if (!data || data.length === 0) {
    if (!expectedUpdatedAt) throw new Error(failMessage);
    throw new Error(before ? EVENT_CONFLICT_MESSAGE : "Event not found.");
  }
  return data[0];
}

// Read-only check for writes that leave the events row itself untouched
// (detach, split pre-check): throws the conflict / not-found message unless
// the row still carries the token. Not atomic with the writes that follow.
async function assertEventUnchanged(id: string, expectedUpdatedAt: string | undefined): Promise<void> {
  if (!expectedUpdatedAt) return;
  const { data, error } = await supabase
    .from("events")
    .select("id")
    .eq("id", id)
    .eq("updated_at", expectedUpdatedAt)
    .maybeSingle();
  if (error) {
    console.error(error);
    throw new Error("Something went wrong saving this event. Check your connection and try again. Your details are still in the form.");
  }
  if (data) return;
  throw new Error((await fetchRow("events", id)) ? EVENT_CONFLICT_MESSAGE : "Event not found.");
}

// Moves a single occurrence to newDate. Never touches new_time/new_end_date —
// the upsert below only ever sends event_id/original_date/new_date, so
// PostgREST's merge-duplicates upsert leaves an existing new_time (set by a
// day-view retime) or new_end_date (set by the resize handle) untouched on
// conflict.
//
// - Non-recurring: updates the event row's event_date directly.
// - Recurring: writes an event_overrides row instead of touching the base
//   event, keyed by originalDate (the natural, anchor-derived date) so
//   dragging the same occurrence again updates this same override row.
//   The row is only deleted when date, time, AND span are all back to
//   natural — dragging the date back while a time or span override still
//   exists must keep the row (just with new_date reset), not destroy those
//   other overrides too.
async function moveOccurrenceImpl(
  event: EventRow,
  originalDate: string,
  newDate: string,
  expectedUpdatedAt?: string
): Promise<AffectedRow[]> {
  await requireRole("editor");
  // Only the non-recurring branch modifies the events row, so only it takes
  // the lock; the recurring branch writes event_overrides alone (which never
  // bumps events.updated_at), so repeated drags of one occurrence can't
  // self-conflict and a token there is deliberately ignored.
  if (event.recurring === "None") {
    const before = await fetchRow("events", event.id);
    const data = await updateEventRowGuarded(
      event.id,
      { event_date: newDate },
      expectedUpdatedAt,
      "Something went wrong moving this event. Please try again.",
      before
    );
    await logActivity({ action: "moved", entity: "event", entityId: event.id, label: event.name, itemDate: newDate });
    return [{ table: "events", id: event.id, before, after: data }];
  }

  const { data: existing, error: fetchError } = await supabase
    .from("event_overrides")
    .select("*")
    .eq("event_id", event.id)
    .eq("original_date", originalDate)
    .maybeSingle();
  if (fetchError) {
    console.error(fetchError);
    throw new Error("Something went wrong moving this event. Please try again.");
  }

  const hasTimeOverride = existing?.new_time != null;
  const hasSpanOverride = existing?.new_end_date != null;
  const hasPreacherOverride = hasGatheringOverride(existing);

  if (newDate === originalDate && !hasTimeOverride && !hasSpanOverride && !hasPreacherOverride) {
    if (existing) {
      const { error } = await supabase.from("event_overrides").delete().eq("id", existing.id);
      if (error) {
        console.error(error);
        throw new Error("Something went wrong moving this event. Please try again.");
      }
      await logActivity({ action: "moved", entity: "event", entityId: event.id, label: event.name, itemDate: newDate });
      return [{ table: "event_overrides", id: existing.id, before: existing, after: null }];
    }
    return [];
  }

  const { data, error } = await supabase
    .from("event_overrides")
    .upsert(
      { event_id: event.id, original_date: originalDate, new_date: newDate },
      { onConflict: "event_id,original_date" }
    )
    .select()
    .single();
  if (error) {
    console.error(error);
    throw new Error("Something went wrong moving this event. Please try again.");
  }
  await logActivity({ action: "moved", entity: "event", entityId: event.id, label: event.name, itemDate: newDate });
  return [{ table: "event_overrides", id: data.id, before: existing, after: data }];
}

// Retimes a single occurrence to newTime (start time only — date is never
// touched here; that's exclusively moveOccurrence's job). Mirrors
// moveOccurrence's shape and the same "only delete when fully natural on
// both axes" rule.
//
// - Non-recurring: updates the base row's event_time directly, recomputing
//   end_time from duration_minutes so the event keeps its length.
// - Recurring: writes/updates event_overrides.new_time, preserving whatever
//   new_date already exists on that row (never included in this function's
//   writes, so a prior date override survives a retime).
async function retimeOccurrenceImpl(
  event: EventRow,
  originalDate: string,
  newTime: string,
  expectedUpdatedAt?: string
): Promise<AffectedRow[]> {
  await requireRole("editor");
  // Lock only where the events row is written (see moveOccurrenceImpl).
  if (event.recurring === "None") {
    const before = await fetchRow("events", event.id);
    const data = await updateEventRowGuarded(
      event.id,
      {
        event_time: newTime,
        end_time:
          event.duration_minutes != null ? computeEndTime(newTime, event.duration_minutes) : null,
      },
      expectedUpdatedAt,
      "Something went wrong retiming this event. Please try again.",
      before
    );
    await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
    return [{ table: "events", id: event.id, before, after: data }];
  }

  const { data: existing, error: fetchError } = await supabase
    .from("event_overrides")
    .select("*")
    .eq("event_id", event.id)
    .eq("original_date", originalDate)
    .maybeSingle();
  if (fetchError) {
    console.error(fetchError);
    throw new Error("Something went wrong retiming this event. Please try again.");
  }

  const dateIsNatural = !existing || existing.new_date === originalDate;
  const spanIsNatural = !existing || existing.new_end_date == null;
  const preacherIsNatural = !hasGatheringOverride(existing);
  // Compare by minute value, not string equality — event.event_time is
  // stored as "HH:mm:ss" but computed drag times are "HH:mm", so a strict
  // string comparison would never match even when genuinely back to natural.
  const timeIsNatural =
    event.event_time != null && timeStrToMinutes(newTime) === timeStrToMinutes(event.event_time);

  if (timeIsNatural && dateIsNatural && spanIsNatural && preacherIsNatural) {
    if (existing) {
      const { error } = await supabase.from("event_overrides").delete().eq("id", existing.id);
      if (error) {
        console.error(error);
        throw new Error("Something went wrong retiming this event. Please try again.");
      }
      await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
      return [{ table: "event_overrides", id: existing.id, before: existing, after: null }];
    }
    return [];
  }

  if (existing) {
    const { data, error } = await supabase
      .from("event_overrides")
      .update({ new_time: timeIsNatural ? null : newTime })
      .eq("id", existing.id)
      .select()
      .single();
    if (error) {
      console.error(error);
      throw new Error("Something went wrong retiming this event. Please try again.");
    }
    await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
    return [{ table: "event_overrides", id: existing.id, before: existing, after: data }];
  }

  const { data, error } = await supabase
    .from("event_overrides")
    .insert({
      event_id: event.id,
      original_date: originalDate,
      new_date: originalDate,
      new_time: newTime,
    })
    .select()
    .single();
  if (error) {
    console.error(error);
    throw new Error("Something went wrong retiming this event. Please try again.");
  }
  await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
  return [{ table: "event_overrides", id: data.id, before: null, after: data }];
}

export interface EventFormValues {
  name: string;
  event_date: string;
  end_date: string | null;
  event_time: string | null;
  end_time: string | null;
  duration_minutes: number | null;
  level: Level;
  location: string | null;
  recurring: Recurring;
  repeat_until: string | null;
  notes: string | null;
  event_type: EventType;
  pastoral_youth: boolean;
  pastoral_poly: boolean;
  pastoral_uni: boolean;
  pastoral_adults: boolean;
  gathering_type: GatheringType | null;
  series: string | null;
  preacher_name: string | null;
  sermon_title: string | null;
  theme: string | null;
  // Optional free-text name. Only sent to the database when non-empty (see
  // withOwner), so saving works before migration 025 adds the column.
  owner?: string | null;
  // Big event (migration 028). Only sent to the database when true, or when an
  // edit changes it from true (see withMajor), so saving works before 028.
  is_major?: boolean;
}

async function createEventImpl(values: EventFormValues): Promise<AffectedRow[]> {
  await requireRole("editor");
  const { id, affected } = await insertEventRow(values);
  await logActivity({ action: "added", entity: "event", entityId: id, label: values.name, itemDate: values.event_date });
  return affected;
}

// `expectedUpdatedAt` is an optional optimistic lock: EventModal passes the
// updated_at the event had when it opened, and a mismatch (someone else saved
// first) fails with EVENT_CONFLICT_MESSAGE, which reaches the client as a
// normal ActionResult error. Omitted, the update is unconditional.
async function updateEventImpl(
  id: string,
  values: EventFormValues,
  expectedUpdatedAt?: string
): Promise<AffectedRow[]> {
  await requireRole("editor");
  const affected = await updateEventRow(id, values, expectedUpdatedAt);
  await logActivity({ action: "edited", entity: "event", entityId: id, label: values.name, itemDate: values.event_date });
  return affected;
}

// Deletes the base event row. event_overrides/event_exceptions have ON
// DELETE CASCADE on event_id, so any per-occurrence overrides/exceptions for
// this event are cleaned up automatically — captured explicitly below so
// undo can bring the whole series (base row + its overrides/exceptions)
// back, not just the base row. For a recurring event this deletes the whole
// series — the confirmation UI is responsible for making that unambiguous
// before calling this.
//
// `expectedUpdatedAt` (optional) makes the delete conditional on the event not
// having been edited since the modal opened. The children are captured first
// as before; a conflict deletes nothing, so the captured rows are discarded.
async function deleteEventImpl(id: string, expectedUpdatedAt?: string): Promise<AffectedRow[]> {
  await requireRole("editor");
  // The four capture reads are independent, so they run as one round trip.
  const [before, overridesRes, exceptionsRes, checklistRes] = await Promise.all([
    fetchRow("events", id),
    supabase.from("event_overrides").select("*").eq("event_id", id),
    supabase.from("event_exceptions").select("*").eq("event_id", id),
    supabase.from("event_checklist_items").select("*").eq("event_id", id),
  ]);
  const { data: overrides, error: overridesError } = overridesRes;
  const { data: exceptions, error: exceptionsError } = exceptionsRes;
  const { data: checklistItems, error: checklistError } = checklistRes;
  if (overridesError || exceptionsError) {
    console.error(overridesError ?? exceptionsError);
    throw new Error("Something went wrong deleting this event. Please try again.");
  }
  // The checklist cascades with the event, so it is captured for undo. Tolerate
  // the table being absent (migration 024 not applied): treat as empty.
  if (checklistError && checklistError.code !== "42P01" && checklistError.code !== "PGRST205") {
    console.error(checklistError);
    throw new Error("Something went wrong deleting this event. Please try again.");
  }

  let deleteQuery = supabase.from("events").delete().eq("id", id);
  if (expectedUpdatedAt) deleteQuery = deleteQuery.eq("updated_at", expectedUpdatedAt);
  const { data: deleted, error } = await deleteQuery.select("id");
  if (error) {
    console.error(error);
    throw new Error("Something went wrong deleting this event. Please try again.");
  }
  if (expectedUpdatedAt && (!deleted || deleted.length === 0)) {
    throw new Error(before ? EVENT_CONFLICT_MESSAGE : "Event not found.");
  }

  const affected: AffectedRow[] = [];
  if (before) affected.push({ table: "events", id, before, after: null });
  for (const row of checklistItems ?? []) {
    affected.push({ table: "event_checklist_items", id: row.id, before: row, after: null });
  }
  for (const row of overrides ?? []) {
    affected.push({ table: "event_overrides", id: row.id, before: row, after: null });
  }
  for (const row of exceptions ?? []) {
    affected.push({ table: "event_exceptions", id: row.id, before: row, after: null });
  }
  if (before) {
    await logActivity({ action: "deleted", entity: "event", entityId: id, label: String(before.name), itemDate: before.event_date });
  }
  return affected;
}

// "Only this event" edit: pulls one occurrence of a recurring series out
// into its own standalone event carrying the edited values, and excepts the
// original date so the series stops generating it. The rest of the series
// (before and after) is untouched.
async function detachOccurrenceImpl(
  event: EventRow,
  originalDate: string,
  values: EventFormValues,
  expectedUpdatedAt?: string
): Promise<AffectedRow[]> {
  await requireRole("editor");
  // The series row isn't modified here (only an exception is added), so the
  // lock is a check-then-write rather than an atomic guard.
  await assertEventUnchanged(event.id, expectedUpdatedAt);
  const row = withMajor(withOwner(pickEventColumns(values)));
  const { data: inserted, error: insertError } = await supabase
    .from("events")
    .insert({ ...row, recurring: "None", repeat_until: null })
    .select()
    .single();
  if (insertError) {
    console.error(insertError);
    if ("owner" in row && isMissingOwnerColumn(insertError)) throw new Error(OWNER_MIGRATION_HINT);
    if ("is_major" in row && isMissingMajorColumn(insertError)) throw new Error(MAJOR_MIGRATION_HINT);
    throw new Error("Something went wrong saving this event. Check your connection and try again. Your details are still in the form.");
  }
  const affected: AffectedRow[] = [{ table: "events", id: inserted.id, before: null, after: inserted }];

  try {
    const { data: existingException } = await supabase
      .from("event_exceptions")
      .select("*")
      .eq("event_id", event.id)
      .eq("original_date", originalDate)
      .maybeSingle();

    const { data: exception, error: exceptionError } = await supabase
      .from("event_exceptions")
      .upsert({ event_id: event.id, original_date: originalDate }, { onConflict: "event_id,original_date" })
      .select()
      .single();
    if (exceptionError) {
      console.error(exceptionError);
      throw new Error("Something went wrong saving this event. Check your connection and try again. Your details are still in the form.");
    }
    affected.push({ table: "event_exceptions", id: exception.id, before: existingException ?? null, after: exception });

    // Any prior date/time-only override on this occurrence is superseded by
    // the standalone event's own fields — remove it so it doesn't linger.
    const { data: existingOverride } = await supabase
      .from("event_overrides")
      .select("*")
      .eq("event_id", event.id)
      .eq("original_date", originalDate)
      .maybeSingle();
    if (existingOverride) {
      const { error: deleteOverrideError } = await supabase
        .from("event_overrides")
        .delete()
        .eq("id", existingOverride.id);
      if (deleteOverrideError) {
        console.error(deleteOverrideError);
        throw new Error("Something went wrong saving this event. Check your connection and try again. Your details are still in the form.");
      }
      affected.push({ table: "event_overrides", id: existingOverride.id, before: existingOverride, after: null });
    }
  } catch (err) {
    // Without the exception the new standalone event would show up next to
    // the unchanged occurrence — remove it so a failure leaves no change.
    console.error("detachOccurrence failed part-way; rolling back:", err);
    await rollbackSplit(affected);
    throw err;
  }

  await logActivity({ action: "edited", entity: "event", entityId: inserted.id, label: values.name, itemDate: values.event_date });
  return affected;
}

// "This and all future events" edit: shortens the original series to end
// the day before this occurrence, then starts a new series from this
// occurrence carrying the edited values. Occurrences before the split stay
// on the original event untouched; overrides/exceptions strictly after the
// split point move to the new series (they still describe real deviations
// under it) — the one exactly on the split date is dropped, since the new
// series' own fields already reflect it directly.
async function splitSeriesFromOccurrenceImpl(
  event: EventRow,
  originalDate: string,
  values: EventFormValues,
  expectedUpdatedAt?: string
): Promise<AffectedRow[]> {
  await requireRole("editor");
  // Editing the very first occurrence "and all future" has nothing to
  // preserve before it — same as editing the whole series in place.
  if (originalDate === event.event_date) {
    return updateEventImpl(event.id, values, expectedUpdatedAt);
  }
  // Fail before inserting the new series; the guarded shorten update below is
  // the atomic check, and rollbackSplit removes the new series if it loses.
  await assertEventUnchanged(event.id, expectedUpdatedAt);

  const affected: AffectedRow[] = [];

  // Order matters for failure safety: insert the new series FIRST, so a failed
  // insert changes nothing. Only then shorten the old series and migrate its
  // overrides/exceptions; if any later step fails, rollbackSplit puts back
  // whatever was already applied (best effort), so the worst case is "no
  // change" rather than a truncated series with nothing replacing it.
  const row = withMajor(withOwner(pickEventColumns(values)));
  const { data: inserted, error: insertError } = await supabase
    .from("events")
    .insert(row)
    .select()
    .single();
  if (insertError) {
    console.error(insertError);
    if ("owner" in row && isMissingOwnerColumn(insertError)) throw new Error(OWNER_MIGRATION_HINT);
    if ("is_major" in row && isMissingMajorColumn(insertError)) throw new Error(MAJOR_MIGRATION_HINT);
    throw new Error("Something went wrong saving this event series. Check your connection and try again. Your details are still in the form.");
  }
  const newEventId = inserted.id as string;
  affected.push({ table: "events", id: newEventId, before: null, after: inserted });

  try {
    const cutoff = toDateStr(subDays(parseDateStr(originalDate), 1));
    const beforeShorten = await fetchRow("events", event.id);
    const shortened = await updateEventRowGuarded(
      event.id,
      { repeat_until: cutoff },
      expectedUpdatedAt,
      "Something went wrong saving this event series. Check your connection and try again. Your details are still in the form.",
      beforeShorten
    );
    affected.push({ table: "events", id: event.id, before: beforeShorten, after: shortened });

    const { data: overridesBefore, error: overridesBeforeError } = await supabase
      .from("event_overrides")
      .select("*")
      .eq("event_id", event.id)
      .gt("original_date", originalDate);
    if (overridesBeforeError) {
      console.error(overridesBeforeError);
      throw new Error("Something went wrong saving this event series. Check your connection and try again. Your details are still in the form.");
    }
    if (overridesBefore && overridesBefore.length > 0) {
      const { data: overridesAfter, error: overrideMigrateError } = await supabase
        .from("event_overrides")
        .update({ event_id: newEventId })
        .eq("event_id", event.id)
        .gt("original_date", originalDate)
        .select();
      if (overrideMigrateError) {
        console.error(overrideMigrateError);
        throw new Error("Something went wrong saving this event series. Check your connection and try again. Your details are still in the form.");
      }
      const afterById = new Map((overridesAfter ?? []).map((row) => [row.id, row]));
      for (const row of overridesBefore) {
        affected.push({ table: "event_overrides", id: row.id, before: row, after: afterById.get(row.id) ?? null });
      }
    }

    const { data: overrideOnSplitDate } = await supabase
      .from("event_overrides")
      .select("*")
      .eq("event_id", event.id)
      .eq("original_date", originalDate)
      .maybeSingle();
    if (overrideOnSplitDate) {
      const { error: overrideDeleteError } = await supabase
        .from("event_overrides")
        .delete()
        .eq("id", overrideOnSplitDate.id);
      if (overrideDeleteError) {
        console.error(overrideDeleteError);
        throw new Error("Something went wrong saving this event series. Check your connection and try again. Your details are still in the form.");
      }
      affected.push({ table: "event_overrides", id: overrideOnSplitDate.id, before: overrideOnSplitDate, after: null });
    }

    const { data: exceptionsBefore, error: exceptionsBeforeError } = await supabase
      .from("event_exceptions")
      .select("*")
      .eq("event_id", event.id)
      .gt("original_date", originalDate);
    if (exceptionsBeforeError) {
      console.error(exceptionsBeforeError);
      throw new Error("Something went wrong saving this event series. Check your connection and try again. Your details are still in the form.");
    }
    if (exceptionsBefore && exceptionsBefore.length > 0) {
      const { data: exceptionsAfter, error: exceptionMigrateError } = await supabase
        .from("event_exceptions")
        .update({ event_id: newEventId })
        .eq("event_id", event.id)
        .gt("original_date", originalDate)
        .select();
      if (exceptionMigrateError) {
        console.error(exceptionMigrateError);
        throw new Error("Something went wrong saving this event series. Check your connection and try again. Your details are still in the form.");
      }
      const afterById = new Map((exceptionsAfter ?? []).map((row) => [row.id, row]));
      for (const row of exceptionsBefore) {
        affected.push({ table: "event_exceptions", id: row.id, before: row, after: afterById.get(row.id) ?? null });
      }
    }

  } catch (err) {
    console.error("splitSeriesFromOccurrence failed part-way; rolling back:", err);
    await rollbackSplit(affected);
    throw err;
  }

  await logActivity({ action: "edited", entity: "event", entityId: newEventId, label: values.name, itemDate: values.event_date });
  return affected;
}

// Best-effort reversal of a half-applied multi-step write: walks the already
// recorded rows newest-first, deleting rows that were created and restoring
// the `before` image of everything else. Failures here are only logged.
async function rollbackSplit(affected: AffectedRow[]): Promise<void> {
  for (const row of [...affected].reverse()) {
    const { error } = row.before === null
      ? await supabase.from(row.table).delete().eq("id", row.id)
      : await supabase.from(row.table).upsert(row.before);
    if (error) console.error("rollbackSplit step failed:", row.table, row.id, error);
  }
}

// Drag-to-resize handle: extends/shrinks a single occurrence's span to end
// on newEndDate. Mirrors retimeOccurrence's shape closely (date is never
// touched here — that's moveOccurrence's job), with the natural span end
// computed from the series' template spanDays rather than a stored field.
//
// - Non-recurring: updates the base row's end_date directly (null when
//   back to single-day, matching how a null end_date is always read).
// - Recurring: writes/updates event_overrides.new_end_date, preserving
//   whatever new_date/new_time already exist on that row.
async function extendOccurrenceSpanImpl(
  event: EventRow,
  originalDate: string,
  newEndDate: string,
  expectedUpdatedAt?: string
): Promise<AffectedRow[]> {
  await requireRole("editor");
  // Lock only where the events row is written (see moveOccurrenceImpl).
  if (event.recurring === "None") {
    const before = await fetchRow("events", event.id);
    const data = await updateEventRowGuarded(
      event.id,
      { end_date: newEndDate === event.event_date ? null : newEndDate },
      expectedUpdatedAt,
      "Something went wrong resizing this event. Please try again.",
      before
    );
    await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
    return [{ table: "events", id: event.id, before, after: data }];
  }

  const naturalEndDate = toDateStr(addDays(parseDateStr(originalDate), computeSpanDays(event)));

  const { data: existing, error: fetchError } = await supabase
    .from("event_overrides")
    .select("*")
    .eq("event_id", event.id)
    .eq("original_date", originalDate)
    .maybeSingle();
  if (fetchError) {
    console.error(fetchError);
    throw new Error("Something went wrong resizing this event. Please try again.");
  }

  const dateIsNatural = !existing || existing.new_date === originalDate;
  const timeIsNatural = !existing || existing.new_time == null;
  const spanIsNatural = newEndDate === naturalEndDate;
  const preacherIsNatural = !hasGatheringOverride(existing);

  if (spanIsNatural && dateIsNatural && timeIsNatural && preacherIsNatural) {
    if (existing) {
      const { error } = await supabase.from("event_overrides").delete().eq("id", existing.id);
      if (error) {
        console.error(error);
        throw new Error("Something went wrong resizing this event. Please try again.");
      }
      await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
      return [{ table: "event_overrides", id: existing.id, before: existing, after: null }];
    }
    return [];
  }

  if (existing) {
    const { data, error } = await supabase
      .from("event_overrides")
      .update({ new_end_date: spanIsNatural ? null : newEndDate })
      .eq("id", existing.id)
      .select()
      .single();
    if (error) {
      console.error(error);
      throw new Error("Something went wrong resizing this event. Please try again.");
    }
    await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
    return [{ table: "event_overrides", id: existing.id, before: existing, after: data }];
  }

  const { data, error } = await supabase
    .from("event_overrides")
    .insert({
      event_id: event.id,
      original_date: originalDate,
      new_date: originalDate,
      new_end_date: newEndDate,
    })
    .select()
    .single();
  if (error) {
    console.error(error);
    throw new Error("Something went wrong resizing this event. Please try again.");
  }
  await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
  return [{ table: "event_overrides", id: data.id, before: null, after: data }];
}

// Left-edge drag handle: changes an occurrence's START date while its END
// date stays put (the mirror of extendOccurrenceSpan). endDate is the
// occurrence's current spanEndDate; callers guarantee newStartDate <= endDate.
//
// - Non-recurring: sets event_date, and end_date (null when it collapses back
//   to a single day, matching how a null end_date is always read).
// - Recurring: writes event_overrides new_date + new_end_date, keyed by
//   originalDate; the row is deleted only when date, span and time are all
//   back to natural.
async function moveOccurrenceStartImpl(
  event: EventRow,
  originalDate: string,
  newStartDate: string,
  endDate: string,
  expectedUpdatedAt?: string
): Promise<AffectedRow[]> {
  await requireRole("editor");
  if (newStartDate > endDate) {
    throw new Error("An event can't start after it ends.");
  }
  if (event.recurring === "None") {
    const before = await fetchRow("events", event.id);
    // Lock only where the events row is written (see moveOccurrenceImpl).
    const data = await updateEventRowGuarded(
      event.id,
      { event_date: newStartDate, end_date: endDate === newStartDate ? null : endDate },
      expectedUpdatedAt,
      "Something went wrong resizing this event. Please try again.",
      before
    );
    await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: newStartDate });
    return [{ table: "events", id: event.id, before, after: data }];
  }

  const naturalEndDate = toDateStr(addDays(parseDateStr(originalDate), computeSpanDays(event)));

  const { data: existing, error: fetchError } = await supabase
    .from("event_overrides")
    .select("*")
    .eq("event_id", event.id)
    .eq("original_date", originalDate)
    .maybeSingle();
  if (fetchError) {
    console.error(fetchError);
    throw new Error("Something went wrong resizing this event. Please try again.");
  }

  const dateIsNatural = newStartDate === originalDate;
  const spanIsNatural = dateIsNatural && endDate === naturalEndDate;
  const timeIsNatural = !existing || existing.new_time == null;
  const preacherIsNatural = !hasGatheringOverride(existing);

  if (dateIsNatural && spanIsNatural && timeIsNatural && preacherIsNatural) {
    if (existing) {
      const { error } = await supabase.from("event_overrides").delete().eq("id", existing.id);
      if (error) {
        console.error(error);
        throw new Error("Something went wrong resizing this event. Please try again.");
      }
      await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
      return [{ table: "event_overrides", id: existing.id, before: existing, after: null }];
    }
    return [];
  }

  const { data, error } = await supabase
    .from("event_overrides")
    .upsert(
      {
        event_id: event.id,
        original_date: originalDate,
        new_date: newStartDate,
        new_end_date: spanIsNatural ? null : endDate,
      },
      { onConflict: "event_id,original_date" }
    )
    .select()
    .single();
  if (error) {
    console.error(error);
    throw new Error("Something went wrong resizing this event. Please try again.");
  }
  await logActivity({ action: "edited", entity: "event", entityId: event.id, label: event.name, itemDate: newStartDate });
  return [{ table: "event_overrides", id: data.id, before: existing ?? null, after: data }];
}

// "All events in the series" drag: shifts the whole series by `delta` days —
// event_date, end_date and repeat_until move together so the weekly/monthly/
// yearly pattern follows — and re-keys every override/exception by the same
// shift (planSeriesShift) so they still line up with the moved occurrences.
// The plan is computed from the stored row, never from client-supplied dates.
//
// PostgREST has no multi-statement transaction, so this follows the split
// pattern: the guarded events update goes first (atomic lock check), then the
// child rows one by one, and rollbackSplit restores everything already applied
// if a later step fails. A shift whose re-keyed rows would overlap each other
// is refused before anything is written.
async function shiftSeriesImpl(eventId: string, delta: number, expectedUpdatedAt?: string): Promise<AffectedRow[]> {
  await requireRole("editor");
  const failMessage = "Something went wrong moving this series. Please try again.";
  const [before, overridesRes, exceptionsRes] = await Promise.all([
    fetchRow("events", eventId),
    supabase.from("event_overrides").select("*").eq("event_id", eventId),
    supabase.from("event_exceptions").select("*").eq("event_id", eventId),
  ]);
  if (!before) throw new Error("Event not found.");
  if (overridesRes.error || exceptionsRes.error) {
    console.error(overridesRes.error ?? exceptionsRes.error);
    throw new Error(failMessage);
  }
  const overrides = overridesRes.data ?? [];
  const exceptions = exceptionsRes.data ?? [];

  const plan = planSeriesShift(before as EventRow, overrides, exceptions, delta);
  if (!plan.ok) throw new Error(plan.error);

  const updated = await updateEventRowGuarded(eventId, pickSeriesShiftColumns(plan.patch), expectedUpdatedAt, failMessage, before);
  const affected: AffectedRow[] = [{ table: "events", id: eventId, before, after: updated }];

  try {
    const steps = [
      ...plan.overrides.map((o) => ({ table: "event_overrides" as const, ...o, before: overrides.find((r) => r.id === o.id)! })),
      ...plan.exceptions.map((x) => ({ table: "event_exceptions" as const, ...x, before: exceptions.find((r) => r.id === x.id)! })),
    ];
    for (const step of steps) {
      const { data, error } = await supabase.from(step.table).update(step.patch).eq("id", step.id).select().single();
      if (error) {
        console.error(error);
        throw new Error(failMessage);
      }
      affected.push({ table: step.table, id: step.id, before: step.before, after: data });
    }
  } catch (err) {
    console.error("shiftSeries failed part-way; rolling back:", err);
    await rollbackSplit(affected);
    throw err;
  }

  await logActivity({ action: "moved", entity: "event", entityId: eventId, label: String(before.name), itemDate: plan.patch.event_date });
  return affected;
}

// "Only this event" delete: excepts the occurrence so the series stops
// generating it, without touching the series or any other occurrence.
async function deleteOccurrenceImpl(event: EventRow, originalDate: string): Promise<AffectedRow[]> {
  await requireRole("editor");
  const failMessage = "Something went wrong deleting this event occurrence. Please try again.";
  // Both lookups are independent and must see the state before the writes.
  const [existingExceptionRes, existingOverrideRes] = await Promise.all([
    supabase
      .from("event_exceptions")
      .select("*")
      .eq("event_id", event.id)
      .eq("original_date", originalDate)
      .maybeSingle(),
    supabase
      .from("event_overrides")
      .select("*")
      .eq("event_id", event.id)
      .eq("original_date", originalDate)
      .maybeSingle(),
  ]);
  if (existingExceptionRes.error || existingOverrideRes.error) {
    console.error(existingExceptionRes.error ?? existingOverrideRes.error);
    throw new Error(failMessage);
  }
  const existingException = existingExceptionRes.data;
  const existingOverride = existingOverrideRes.data;

  // Except the occurrence first: if this fails, the override is left alone.
  const { data: exception, error: exceptionError } = await supabase
    .from("event_exceptions")
    .upsert({ event_id: event.id, original_date: originalDate }, { onConflict: "event_id,original_date" })
    .select()
    .single();
  if (exceptionError) {
    console.error(exceptionError);
    throw new Error(failMessage);
  }
  const affected: AffectedRow[] = [
    { table: "event_exceptions", id: exception.id, before: existingException ?? null, after: exception },
  ];

  if (existingOverride) {
    const { error: deleteOverrideError } = await supabase
      .from("event_overrides")
      .delete()
      .eq("id", existingOverride.id);
    if (deleteOverrideError) {
      console.error(deleteOverrideError);
      throw new Error(failMessage);
    }
    affected.push({ table: "event_overrides", id: existingOverride.id, before: existingOverride, after: null });
  }

  await logActivity({ action: "deleted", entity: "event", entityId: event.id, label: event.name, itemDate: originalDate });
  return affected;
}

// "This and following events" delete: ends the series at the last natural
// occurrence before `originalDate` and removes the override/exception rows from
// that date on. The first occurrence has nothing earlier to keep, so it is a
// whole-series delete. The guarded events update goes first (atomic lock check);
// if a later step fails, rollbackSplit puts back what was already applied.
async function deleteFollowingImpl(event: EventRow, originalDate: string, expectedUpdatedAt?: string): Promise<AffectedRow[]> {
  await requireRole("editor");
  const failMessage = "Something went wrong deleting these events. Please try again.";
  const [before, overridesRes, exceptionsRes] = await Promise.all([
    fetchRow("events", event.id),
    supabase.from("event_overrides").select("id, original_date").eq("event_id", event.id),
    supabase.from("event_exceptions").select("id, original_date").eq("event_id", event.id),
  ]);
  if (!before) throw new Error("Event not found.");
  if (overridesRes.error || exceptionsRes.error) {
    console.error(overridesRes.error ?? exceptionsRes.error);
    throw new Error(failMessage);
  }
  // Planned from the stored row, never the client's copy.
  const plan = planTruncateFollowing(before as EventRow, originalDate, overridesRes.data ?? [], exceptionsRes.data ?? []);
  if (plan.kind === "error") throw new Error(plan.error);
  if (plan.kind === "wholeSeries") return deleteEventImpl(event.id, expectedUpdatedAt);

  const updated = await updateEventRowGuarded(event.id, { repeat_until: plan.repeatUntil }, expectedUpdatedAt, failMessage, before);
  const affected: AffectedRow[] = [{ table: "events", id: event.id, before, after: updated }];

  const removeRows = async (table: "event_overrides" | "event_exceptions", ids: string[]) => {
    if (ids.length === 0) return [];
    const { data, error } = await supabase.from(table).delete().in("id", ids).select();
    if (error) {
      console.error(error);
      throw new Error(failMessage);
    }
    return (data ?? []).map((row): AffectedRow => ({ table, id: row.id, before: row, after: null }));
  };
  const results = await Promise.allSettled([
    removeRows("event_overrides", plan.overrideIds),
    removeRows("event_exceptions", plan.exceptionIds),
  ]);
  for (const r of results) if (r.status === "fulfilled") affected.push(...r.value);
  const failed = results.find((r) => r.status === "rejected");
  if (failed) {
    console.error("deleteFollowing failed part-way; rolling back");
    await rollbackSplit(affected);
    throw (failed as PromiseRejectedResult).reason;
  }

  await logActivity({ action: "deleted", entity: "event", entityId: event.id, label: String(before.name), itemDate: originalDate });
  return affected;
}

// Sets ONE date's preacher and Gathering Type on a repeating series, keeping
// that date in the series (unlike detachOccurrence). Stored in
// event_overrides.preacher_name / gathering_type (migration 033): see
// lib/preacherOverride.ts. Non-repeating events edit the event row instead.
async function setOccurrenceGatheringImpl(
  event: EventRow,
  originalDate: string,
  preacher: string | null,
  gatheringType: GatheringType | null
): Promise<AffectedRow[]> {
  await requireRole("editor");
  const failMessage = "Something went wrong saving the preacher. Please try again.";
  if (!isValidDateStr(originalDate)) throw new Error("That date isn't valid.");
  if (preacher != null && typeof preacher !== "string") throw new Error("Preacher must be a name.");
  if ((preacher ?? "").length > 120) throw new Error("Preacher must be 120 characters or fewer.");
  if (gatheringType != null && !isGatheringType(gatheringType)) throw new Error("Choose a valid Gathering Type.");

  // Plan against the stored series row, never the client's copy.
  const series = (await fetchRow("events", event.id)) as EventRow | null;
  if (!series) throw new Error("Event not found.");
  if (series.recurring === "None") throw new Error("This event doesn't repeat. Edit the event instead.");
  if (series.event_type !== "Gathering") throw new Error("Only a Gathering has a preacher.");
  const { data: exceptionRows, error: exceptionFetchError } = await supabase
    .from("event_exceptions")
    .select("original_date")
    .eq("event_id", event.id);
  if (exceptionFetchError) {
    console.error(exceptionFetchError);
    throw new Error(failMessage);
  }
  const exceptionDates = new Set<string>((exceptionRows ?? []).map((r: { original_date: string }) => r.original_date));
  if (!isSeriesOccurrenceDate(series, originalDate, exceptionDates)) {
    throw new Error("That date isn't part of this repeating event.");
  }
  const { data: existing, error: fetchError } = await supabase
    .from("event_overrides")
    .select("*")
    .eq("event_id", event.id)
    .eq("original_date", originalDate)
    .maybeSingle();
  if (fetchError) {
    console.error(fetchError);
    throw new Error(failMessage);
  }

  const plan = planGatheringOverride(existing, series, { preacher, type: gatheringType });
  const log = () =>
    logActivity({ action: "edited", entity: "event", entityId: event.id, label: series.name, itemDate: originalDate });
  const fail = (error: { code?: string; message?: string }): never => {
    console.error(error);
    if (/preacher_name|gathering_type/i.test(error.message ?? "") || error.code === "42703" || error.code === "PGRST204") {
      throw new Error(PREACHER_MIGRATION_HINT);
    }
    throw new Error(failMessage);
  };

  if (plan.kind === "none") return [];
  if (plan.kind === "delete") {
    const { error } = await supabase.from("event_overrides").delete().eq("id", existing!.id);
    if (error) fail(error);
    await log();
    return [{ table: "event_overrides", id: existing!.id, before: existing, after: null }];
  }
  const fields = { preacher_name: plan.preacher_name, gathering_type: plan.gathering_type };
  if (plan.kind === "update") {
    const { data, error } = await supabase.from("event_overrides").update(fields).eq("id", existing!.id).select().single();
    if (error) fail(error);
    await log();
    return [{ table: "event_overrides", id: existing!.id, before: existing, after: data }];
  }
  const { data, error } = await supabase
    .from("event_overrides")
    .insert({ event_id: event.id, original_date: originalDate, new_date: originalDate, ...fields })
    .select()
    .single();
  if (error) fail(error);
  await log();
  return [{ table: "event_overrides", id: data.id, before: null, after: data }];
}

// Public Server Actions: every one returns an ActionResult (see lib/actionResult.ts).
export async function moveOccurrence(...args: Parameters<typeof moveOccurrenceImpl>) {
  return runAction(() => moveOccurrenceImpl(...args));
}

export async function setOccurrenceGathering(...args: Parameters<typeof setOccurrenceGatheringImpl>) {
  return runAction(() => setOccurrenceGatheringImpl(...args));
}

export async function retimeOccurrence(...args: Parameters<typeof retimeOccurrenceImpl>) {
  return runAction(() => retimeOccurrenceImpl(...args));
}

export async function createEvent(...args: Parameters<typeof createEventImpl>) {
  return runAction(() => createEventImpl(...args));
}

export async function updateEvent(...args: Parameters<typeof updateEventImpl>) {
  return runAction(() => updateEventImpl(...args));
}

// Fresh copy of one event, for the modal's "Reload" after an edit conflict.
async function getEventByIdImpl(id: string): Promise<EventRow | null> {
  await requireRole("viewer");
  return (await fetchRow("events", id)) as EventRow | null;
}

export async function getEventById(...args: Parameters<typeof getEventByIdImpl>) {
  return runAction(() => getEventByIdImpl(...args));
}

export async function deleteEvent(...args: Parameters<typeof deleteEventImpl>) {
  return runAction(() => deleteEventImpl(...args));
}

export async function detachOccurrence(...args: Parameters<typeof detachOccurrenceImpl>) {
  return runAction(() => detachOccurrenceImpl(...args));
}

export async function splitSeriesFromOccurrence(...args: Parameters<typeof splitSeriesFromOccurrenceImpl>) {
  return runAction(() => splitSeriesFromOccurrenceImpl(...args));
}

export async function extendOccurrenceSpan(...args: Parameters<typeof extendOccurrenceSpanImpl>) {
  return runAction(() => extendOccurrenceSpanImpl(...args));
}

export async function moveOccurrenceStart(...args: Parameters<typeof moveOccurrenceStartImpl>) {
  return runAction(() => moveOccurrenceStartImpl(...args));
}

export async function shiftSeries(...args: Parameters<typeof shiftSeriesImpl>) {
  return runAction(() => shiftSeriesImpl(...args));
}

export async function deleteOccurrence(...args: Parameters<typeof deleteOccurrenceImpl>) {
  return runAction(() => deleteOccurrenceImpl(...args));
}

export async function deleteFollowing(...args: Parameters<typeof deleteFollowingImpl>) {
  return runAction(() => deleteFollowingImpl(...args));
}
