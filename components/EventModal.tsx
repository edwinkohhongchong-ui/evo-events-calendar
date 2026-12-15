"use client";

import { useEffect, useRef, useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ChecklistTemplateWithItems, EventOccurrence, EventRow, EventType, GatheringType, Level, LevelRow, Recurring } from "@/lib/types";
import { applyChecklistTemplate, getChecklistTemplateOptions } from "@/lib/eventChecklistActions";
import { SUGGESTED_TEMPLATE_BY_GATHERING_TYPE } from "@/lib/eventChecklist";
import {
  createEvent,
  updateEvent,
  getEventById,
  detachOccurrence,
  setOccurrenceGathering,
  splitSeriesFromOccurrence,
  EventFormValues,
} from "@/lib/actions";
import { autoGatheringName } from "@/lib/preacherOverride";
import { isTgWithoutGroup, reachesGroupCalendars } from "@/lib/feedScopes";
import { unwrap } from "@/lib/actionResult";
import { isEventConflict } from "@/lib/eventConflict";
import { DeleteRequest, deleteScopeOccurrence } from "@/lib/eventDelete";
import { computeDuration, computeEndTime, endsNextDay } from "@/lib/timeMath";
import { format } from "date-fns";
import { formatDateDisplay, formatEventTimeRange, parseDateStr } from "@/lib/dates";
import { PastoralFocus, applyTitlePrefix, stripTitlePrefix } from "@/lib/pastoralFocus";
import { GATHERING_TYPES } from "@/lib/constants";
import { eventTypeButtonNames } from "@/lib/quickAdd";
import { useUndo } from "@/lib/undo/UndoProvider";
import { useIsEditor } from "@/lib/roleContext";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { useOwnerOptions } from "@/lib/useOwnerOptions";
import { OWNER_MAX, normalizeOwner } from "@/lib/owner";
import ConfirmDialog from "./ConfirmDialog";
import ModalShell from "./ui/ModalShell";
import { INPUT, LABEL, TEXTAREA } from "./ui/fieldStyles";
import AutoGrowTextarea from "./ui/AutoGrowTextarea";
import DetailsText from "./ui/DetailsText";
import Button from "./ui/Button";
import Pill from "./ui/Pill";
import { CheckSquareIcon, ChevronIcon, MapPinIcon, PencilIcon, RepeatIcon, StickyNoteIcon, ClockIcon } from "./icons";
import { useLevelColor } from "@/lib/levelColorContext";
import { dotStyle } from "@/lib/colorStyle";
import RecurringScopeDialog from "./RecurringScopeDialog";
import HelpTip from "./HelpTip";
import EventChecklist from "./EventChecklist";

interface EventModalProps {
  mode: "add" | "edit";
  initialDate?: string;
  // Pre-fill for a new event handed over from the quick-add popover.
  initialName?: string;
  initialTime?: string;
  initialLevel?: string;
  initialPastoral?: PastoralFocus;
  event?: EventRow;
  // The specific occurrence being edited — present whenever this modal was
  // opened from a rendered occurrence (calendar, day view, category list).
  // Pre-fills date/time from the occurrence's effective (post-override)
  // values, and is required to resolve "only this event" vs "all future
  // events" when the underlying event is a recurring series.
  occurrence?: EventOccurrence;
  levels: LevelRow[];
  onClose: () => void;
  onSaved: () => void;
  // The event no longer exists (found out on Reload): close and refresh.
  onDeleted: () => void;
  // Delete confirmed. The parent closes the modal and runs the delete in the
  // background (lib/useOptimisticDelete.ts), so this never waits on the server.
  onDelete: (request: DeleteRequest) => void;
}

type Step = "view" | "form" | "editScope" | "deleteScope";

const RECURRING_OPTIONS: Recurring[] = ["None", "Weekly", "Monthly", "Yearly"];


function CategoryDot({ levelName }: { levelName: string }) {
  const dot = dotStyle(useLevelColor(levelName));
  return <span className={`h-2 w-2 shrink-0 rounded-full ${dot.className}`} style={dot.style} aria-hidden="true" />;
}

// Segmented-control button used for Type and Category.
function Seg({
  active,
  disabled,
  title,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={[
        "inline-flex min-h-[36px] min-w-0 flex-1 items-center whitespace-nowrap justify-center gap-1.5 rounded-pill px-3 text-body font-medium transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-40",
        active ? "bg-navy text-white" : "bg-fill text-ink hover:bg-line",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

type EventModalInnerProps = EventModalProps & {
  /** Edit mode, Editors only: reopen as an Add form pre-filled from this event. */
  onDuplicate?: (source: EventRow) => void;
  /** Add form pre-filled from an existing event: no checklist template pre-selected. */
  isDuplicate?: boolean;
  /** Edit conflict: fetch the latest event and remount with it. */
  onReload?: (eventId: string) => Promise<void>;
};

// "Duplicate" swaps the edit modal for an Add form pre-filled from the
// event (no id, so Save goes through the normal createEvent path). Overrides
// and exceptions are deliberately not copied: only the event row's own fields.
export default function EventModal(props: EventModalProps) {
  const router = useRouter();
  const [duplicateOf, setDuplicateOf] = useState<EventRow | null>(null);
  // After an edit conflict, "Reload" swaps in the latest row (and drops the
  // clicked occurrence, whose times may be stale) by remounting the modal.
  const [reloaded, setReloaded] = useState<{ event: EventRow; n: number } | null>(null);

  async function reload(eventId: string) {
    const fresh = unwrap(await getEventById(eventId));
    router.refresh();
    if (!fresh) {
      props.onDeleted();
      return;
    }
    setReloaded((r) => ({ event: fresh, n: (r?.n ?? 0) + 1 }));
  }

  if (duplicateOf) {
    return (
      <EventModalInner
        key="duplicate"
        {...props}
        mode="add"
        event={duplicateOf}
        occurrence={undefined}
        initialDate={duplicateOf.event_date}
        isDuplicate
      />
    );
  }
  return (
    <EventModalInner
      key={reloaded?.n ?? 0}
      {...props}
      event={reloaded?.event ?? props.event}
      occurrence={reloaded ? undefined : props.occurrence}
      onDuplicate={setDuplicateOf}
      onReload={reload}
    />
  );
}

function EventModalInner({
  mode,
  initialDate,
  initialName,
  initialTime,
  initialLevel,
  initialPastoral,
  event,
  occurrence,
  levels,
  onClose,
  onSaved,
  onDelete,
  onDuplicate,
  isDuplicate = false,
  onReload,
}: EventModalInnerProps) {
  const { record } = useUndo();
  const isEditor = useIsEditor();
  const [eventType, setEventType] = useState<EventType>(event?.event_type ?? "Event");
  // The Name field always holds the bare title, never the Y/P/U/A prefix —
  // an existing prefix (baked into event.name at save time, see handleSubmit)
  // is stripped back off here so editing doesn't require the user to touch
  // the prefix text directly.
  const [name, setName] = useState(() =>
    event && event.event_type === "Event" ? stripTitlePrefix(event.name) : event?.name ?? initialName ?? ""
  );
  // Once the user types into Name directly, stop overwriting it when
  // Gathering Type or Preacher Name change — an existing event's name
  // counts as already "touched" (never overridden just by opening the
  // form). Mirrors the same pattern used for Season/Level color suggestion.
  const [nameTouched, setNameTouched] = useState(!!event || !!initialName);
  const [pastoralFocus, setPastoralFocus] = useState<PastoralFocus>({
    youth: event?.pastoral_youth ?? initialPastoral?.youth ?? false,
    poly: event?.pastoral_poly ?? initialPastoral?.poly ?? false,
    uni: event?.pastoral_uni ?? initialPastoral?.uni ?? false,
    adults: event?.pastoral_adults ?? initialPastoral?.adults ?? false,
  });
  const [gatheringType, setGatheringType] = useState<GatheringType>(
    event?.gathering_type ?? GATHERING_TYPES[0]
  );
  const [series, setSeries] = useState(event?.series ?? "");
  const [preacherName, setPreacherName] = useState(event?.preacher_name ?? "");
  const [preacherDraft, setPreacherDraft] = useState(event?.preacher_name ?? "");
  // null = a legacy Gathering with no type yet; only sent when the user picks one.
  const [typeDraft, setTypeDraft] = useState<GatheringType | null>(event?.gathering_type ?? null);
  const [gatherEditing, setGatherEditing] = useState(false);
  // Generic TG event with no group ticked: warn once before saving (Save anyway skips it).
  const [tgWarn, setTgWarn] = useState(false);
  const tgSkipRef = useRef(false);
  const [preacherSaving, setPreacherSaving] = useState(false);
  const [sermonTitle, setSermonTitle] = useState(event?.sermon_title ?? "");
  const [theme, setTheme] = useState(event?.theme ?? "");
  const [eventDate, setEventDate] = useState(occurrence?.occurrenceDate ?? event?.event_date ?? initialDate ?? "");
  // Blank means single-day. Pre-filled from the occurrence's effective span
  // (post drag-to-resize), falling back to the base event's own end_date.
  const [endDate, setEndDate] = useState(() => {
    const effective = occurrence?.spanEndDate ?? event?.end_date ?? "";
    return effective && effective !== (occurrence?.occurrenceDate ?? event?.event_date) ? effective : "";
  });
  const [eventTime, setEventTime] = useState(
    (occurrence?.startTime ?? event?.event_time)?.slice(0, 5) ?? initialTime ?? ""
  );
  const [endTime, setEndTime] = useState((occurrence?.endTime ?? event?.end_time)?.slice(0, 5) ?? "");
  const [durationMinutes, setDurationMinutes] = useState(
    event?.duration_minutes != null ? String(event.duration_minutes) : ""
  );
  // Blank (not levels[0]) for a brand-new event — an unset category is more
  // honest than silently pre-selecting whichever category happens to sort
  // first, which a leader could easily save without ever noticing (see
  // Pastor review finding #1).
  const [level, setLevel] = useState<Level>(event?.level ?? initialLevel ?? "");
  const [location, setLocation] = useState(event?.location ?? "");
  const [owner, setOwner] = useState(event?.owner ?? "");
  const [isMajor, setIsMajor] = useState(event?.is_major === true);
  const ownerOptions = useOwnerOptions(isEditor);
  const [recurring, setRecurring] = useState<Recurring>(event?.recurring ?? "None");
  const [repeatUntil, setRepeatUntil] = useState(event?.repeat_until ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  // "More details" stays closed for a quick add, but opens by itself whenever
  // one of the fields inside it already has a value (editing an existing
  // event, or a recurring/multi-day one) so nothing is ever hidden.
  const [moreOpen, setMoreOpen] = useState(
    () =>
      !!(
        (event &&
          (event.end_date ||
            event.end_time ||
            event.duration_minutes != null ||
            event.location ||
            event.owner ||
            event.is_major ||
            event.notes ||
            event.recurring !== "None")) ||
        (occurrence && (occurrence.spanEndDate !== occurrence.occurrenceDate || occurrence.endTime))
      )
  );
  // Optional checklist copied onto a brand-new one-off event right after it is
  // created. A suggested template is pre-selected (visibly) for Big Day and
  // Easter/XMAS gatherings until the user picks something themselves.
  const [checklistTemplates, setChecklistTemplates] = useState<ChecklistTemplateWithItems[]>([]);
  const [checklistChoice, setChecklistChoice] = useState<string | null>(isDuplicate ? "" : null); // null = untouched; "" = explicitly none
  // Set once the event row exists, so a retry after a failed checklist step
  // doesn't create the event twice.
  const [createdEventId, setCreatedEventId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  // Lock token for updateEvent; advanced after each successful save so a
  // user's own consecutive saves never conflict with themselves.
  const [lockToken, setLockToken] = useState(event?.updated_at);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Clicking an occurrence opens straight into a read-only "confirmed
  // values" view — editing is a deliberate extra step (the Edit button),
  // not the default. Adding a brand new event has nothing to view yet, so
  // it goes straight to the form.
  const [step, setStep] = useState<Step>(mode === "edit" ? "view" : "form");
  const [pendingValues, setPendingValues] = useState<EventFormValues | null>(null);

  // Escape backs out of the quick editor, then the inline delete confirm, before closing the modal.
  // Duplicate opens with the Date focused: the one thing the user must change.
  const dateRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isDuplicate) dateRef.current?.focus();
  }, [isDuplicate]);
  const sameDateAsOriginal = isDuplicate && !!event && eventDate === event.event_date;

  useEscapeKey(() => (gatherEditing && step === "view" ? setGatherEditing(false) : confirmDelete ? setConfirmDelete(false) : onClose()));

  useEffect(() => {
    if (mode !== "add" || !isEditor) return;
    (async () => {
      try {
        setChecklistTemplates(unwrap(await getChecklistTemplateOptions()));
      } catch {
        /* no picker if templates can't be loaded; the event can still be saved */
      }
    })();
  }, [mode, isEditor]);
  const suggestedTemplateName =
    eventType === "Gathering" ? SUGGESTED_TEMPLATE_BY_GATHERING_TYPE[gatheringType] : undefined;
  const suggestedTemplate = suggestedTemplateName
    ? checklistTemplates.find((t) => t.name === suggestedTemplateName)
    : undefined;
  const checklistTemplateId = checklistChoice ?? suggestedTemplate?.id ?? "";

  const isRecurringSeries = mode === "edit" && !!event && event.recurring !== "None";
  // Edit scope needs the specific occurrence that was clicked.
  const canChooseScope = isRecurringSeries && !!occurrence;
  // Delete scope is offered for every recurring event: with no clicked
  // occurrence (overdue pill, post-Reload) it anchors on the series' first date.
  const deleteOccurrenceTarget = mode === "edit" && event ? deleteScopeOccurrence(event, occurrence) : undefined;
  const wrapsPastMidnight = !!eventTime && !!endTime && endsNextDay(eventTime, endTime);

  // Start/End/Duration stay independently editable at all times — each
  // handler recomputes only the one derived field for that edit, and never
  // touches whichever field the user just typed into.
  function handleStartTimeChange(value: string) {
    setEventTime(value);
    if (value && durationMinutes !== "") {
      const duration = Number(durationMinutes);
      if (!Number.isNaN(duration)) {
        setEndTime(computeEndTime(value, duration));
      }
    }
  }

  function handleDurationChange(value: string) {
    setDurationMinutes(value);
    if (eventTime && value !== "") {
      const duration = Number(value);
      if (!Number.isNaN(duration)) {
        setEndTime(computeEndTime(eventTime, duration));
      }
    }
  }

  function handleEndTimeChange(value: string) {
    setEndTime(value);
    if (eventTime && value) {
      setDurationMinutes(String(computeDuration(eventTime, value)));
    }
  }

  function handleNameChange(value: string) {
    setName(value);
    setNameTouched(true);
  }

  // "Gathering with Edwin Koh" — Gathering Type alone if no preacher is set
  // yet. Only auto-applied while the user hasn't typed into Name directly.
  function handleGatheringTypeChange(type: GatheringType) {
    setGatheringType(type);
    if (!nameTouched) {
      setName(autoGatheringName(type, preacherName));
    }
  }

  function handlePreacherNameChange(value: string) {
    setPreacherName(value);
    if (!nameTouched) {
      setName(autoGatheringName(gatheringType, value));
    }
  }

  // The Event-type picker is built from the Categories table, so adding,
  // renaming or deleting a category shows up here with its exact name.
  // Gatherings keep their own flat Level dropdown.

  // What actually gets saved, shown so a mistake is caught before Save
  // rather than after — same title-prefix logic handleSubmit uses, not a
  // separate approximation of it.
  function previewLines(): string[] {
    const baseName = name.trim() || "…";
    const titleLine = eventType === "Event" ? applyTitlePrefix(baseName, pastoralFocus) : baseName;
    const lines = [titleLine];

    if (eventType === "Gathering") {
      const subtitle = [series.trim(), sermonTitle.trim()].filter(Boolean).join(" — ");
      if (subtitle) lines.push(subtitle);
    }

    const timeLine = formatEventTimeRange(eventTime ? `${eventTime}:00` : null, endTime ? `${endTime}:00` : null);
    if (timeLine) lines.push(timeLine);

    return lines;
  }

  // The form's current state as saveable values (shared by Save and the inline preacher edit).
  function buildValues(nameValue: string, preacher: string, type: GatheringType | null = gatheringType): EventFormValues {
    const baseName = nameValue.trim();
    return {
      name: eventType === "Event" ? applyTitlePrefix(baseName, pastoralFocus) : baseName,
      event_date: eventDate,
      end_date: endDate && endDate !== eventDate ? endDate : null,
      event_time: eventTime || null,
      end_time: endTime || null,
      duration_minutes: durationMinutes !== "" ? Number(durationMinutes) : null,
      level,
      location: location.trim() || null,
      owner: normalizeOwner(owner) || null,
      is_major: isMajor,
      recurring,
      repeat_until: recurring === "None" ? null : repeatUntil || null,
      notes: notes.trim() || null,
      event_type: eventType,
      pastoral_youth: eventType === "Event" && pastoralFocus.youth,
      pastoral_poly: eventType === "Event" && pastoralFocus.poly,
      pastoral_uni: eventType === "Event" && pastoralFocus.uni,
      pastoral_adults: eventType === "Event" && pastoralFocus.adults,
      gathering_type: eventType === "Gathering" ? type : null,
      series: eventType === "Gathering" ? series.trim() || null : null,
      preacher_name: eventType === "Gathering" ? preacher.trim() || null : null,
      sermon_title: eventType === "Gathering" ? sermonTitle.trim() || null : null,
      theme: eventType === "Gathering" ? theme.trim() || null : null,
    };
  }

  // Quick edit of Gathering Type + Preacher from the details view (click the
  // title). On a repeating series it is stored as a per-date override, so that
  // Sunday stays in the series with its own preacher/type (clearing the preacher
  // means "no preacher this date"). A single event edits its own row. A series
  // opened without a specific occurrence has no date to attach it to, so the
  // quick edit isn't offered there (use Edit).
  const canQuickEditGathering =
    isEditor && mode === "edit" && eventType === "Gathering" && !!event && (!isRecurringSeries || !!occurrence);

  // The stored name is the auto-built "<type> with <preacher>" one (so saving renames it).
  const gatherNameIsAuto = !!event?.gathering_type && name === autoGatheringName(event.gathering_type, preacherName);
  const repeatDateShort = eventDate ? format(parseDateStr(eventDate), "d MMM") : "";

  function startGatherEdit() {
    setPreacherDraft(preacherName);
    setTypeDraft(event?.gathering_type ?? null);
    setFormError(null);
    setGatherEditing(true);
  }

  async function saveGatheringInline() {
    if (!event || !canQuickEditGathering || preacherSaving) return;
    const next = preacherDraft.trim();
    if (next === preacherName.trim() && typeDraft === (event.gathering_type ?? null)) {
      setGatherEditing(false);
      return;
    }
    setPreacherSaving(true);
    setFormError(null);
    try {
      if (canChooseScope && occurrence) {
        const affected = unwrap(await setOccurrenceGathering(event, occurrence.originalDate, next, typeDraft));
        record(`Set preacher on "${name}" (${occurrence.originalDate})`, affected);
      } else {
        const values = buildValues(gatherNameIsAuto ? autoGatheringName(typeDraft ?? gatheringType, next) : name, next, typeDraft);
        const affected = unwrap(await updateEvent(event.id, values, lockToken));
        record(`Edit "${values.name}"`, affected);
      }
      onSaved();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't save. Check your connection and try again.";
      setConflict(isEventConflict(message));
      setFormError(message);
      setPreacherSaving(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError("Name is required.");
      return;
    }
    if (!eventDate) {
      setFormError("Date is required.");
      return;
    }
    if (!level) {
      setFormError("Choose a category.");
      return;
    }
    if (!levels.some((l) => l.name === level)) {
      // Caught here because the server's own message is hidden in production.
      setFormError(`There's no “${level}” category. Add it with + Category (exact name), then try again.`);
      return;
    }

    const values = buildValues(name, preacherName);

    const skipTgWarning = tgSkipRef.current;
    tgSkipRef.current = false;
    if (!skipTgWarning && isTgWithoutGroup(values)) {
      setTgWarn(true);
      return;
    }

    if (canChooseScope) {
      setPendingValues(values);
      setStep("editScope");
      return;
    }

    setSaving(true);
    try {
      if (mode === "add") {
        let newId = createdEventId;
        if (!newId) {
          const affected = unwrap(await createEvent(values));
          record(`Add "${values.name}"`, affected);
          newId = affected.find((a) => a.table === "events")?.id ?? null;
          setCreatedEventId(newId);
        }
        if (newId && recurring === "None" && checklistTemplateId) {
          try {
            unwrap(await applyChecklistTemplate(newId, checklistTemplateId));
          } catch (err) {
            setFormError(
              `The event was saved, but its checklist couldn't be added: ${
                err instanceof Error ? err.message : "please try again."
              } Press Save to retry, or add it later from the event's details.`
            );
            setSaving(false);
            return;
          }
        }
      } else if (event) {
        const affected = unwrap(await updateEvent(event.id, values, lockToken));
        record(`Edit "${values.name}"`, affected);
        const next = affected.find((a) => a.table === "events")?.after?.updated_at;
        if (typeof next === "string") setLockToken(next);
      }
      onSaved();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong saving this event. Check your connection and try again. Your details are still in the form.";
      setConflict(isEventConflict(message));
      setFormError(message);
      setSaving(false);
    }
  }

  function saveDespiteTgWarning() {
    tgSkipRef.current = true;
    setTgWarn(false);
    (document.getElementById("event-form") as HTMLFormElement | null)?.requestSubmit();
  }

  async function handleReload() {
    if (!event || !onReload) return;
    setReloading(true);
    try {
      await onReload(event.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't reload this event. Please try again.");
      setReloading(false);
    }
  }

  async function handleEditScope(scope: "only" | "future") {
    if (!pendingValues || !event || !occurrence) return;
    setSaving(true);
    setFormError(null);
    try {
      if (scope === "only") {
        const affected = unwrap(await detachOccurrence(event, occurrence.originalDate, pendingValues, lockToken));
        record(`Edit "${pendingValues.name}" (only this event)`, affected);
      } else {
        const affected = unwrap(await splitSeriesFromOccurrence(event, occurrence.originalDate, pendingValues, lockToken));
        record(`Edit "${pendingValues.name}" (this and future events)`, affected);
      }
      onSaved();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong saving this event. Check your connection and try again. Your details are still in the form.";
      setConflict(isEventConflict(message));
      setFormError(message);
      setSaving(false);
    }
  }

  function handleDeleteClick() {
    if (deleteOccurrenceTarget) {
      setStep("deleteScope");
    } else {
      setConfirmDelete(true);
    }
  }

  function handleDeleteOnlyThis() {
    if (!event || !deleteOccurrenceTarget) return;
    onDelete({ scope: "occurrence", event, originalDate: deleteOccurrenceTarget.originalDate });
  }

  function handleDeleteFollowing() {
    if (!event || !deleteOccurrenceTarget) return;
    onDelete({ scope: "following", event, originalDate: deleteOccurrenceTarget.originalDate, lockToken });
  }

  function handleDelete() {
    if (!event) return;
    onDelete({ scope: "series", event, lockToken });
  }

  // The event as it appears on the clicked date (post-override time/span), minus its id.
  function duplicateSource(): EventRow | null {
    if (!event) return null;
    const date = occurrence?.occurrenceDate ?? event.event_date;
    const spanEnd = occurrence?.spanEndDate ?? event.end_date;
    return {
      ...event,
      id: "",
      event_date: date,
      end_date: spanEnd && spanEnd !== date ? spanEnd : null,
      event_time: occurrence?.startTime ?? event.event_time,
      end_time: occurrence?.endTime ?? event.end_time,
    };
  }

  const title = mode === "add" ? (isDuplicate ? "Duplicate Event" : "Add Event") : step === "view" ? "Event Details" : "Edit Event";
  const subtitle =
    isRecurringSeries && step === "form" && !confirmDelete
      ? canChooseScope
        ? "Part of a repeating series. You'll choose how far changes apply."
        : "Changes apply to the whole series."
      : undefined;

  const deleteButton = (
    <Button variant="ghost" size="sm" className="!text-danger hover:!bg-danger/10" onClick={handleDeleteClick}>
      Delete
    </Button>
  );

  let footer: React.ReactNode = undefined;
  if (!confirmDelete && step === "view") {
    footer = (
      <>
        <div>{isEditor && deleteButton}</div>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {isEditor && onDuplicate && (
            <Button
              variant="ghost"
              onClick={() => {
                const source = duplicateSource();
                if (source) onDuplicate(source);
              }}
            >
              Duplicate
            </Button>
          )}
          {/* Disabled while the quick editor is open so Save there is the only primary action. */}
          {isEditor && (
            <Button onClick={() => setStep("form")} disabled={gatherEditing}>
              Edit
            </Button>
          )}
        </div>
      </>
    );
  } else if (!confirmDelete && step === "form") {
    footer = (
      <>
        <div>{mode === "edit" && isEditor && deleteButton}</div>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => (mode === "edit" ? setStep("view") : onClose())}>
            Cancel
          </Button>
          <Button type="submit" form="event-form" loading={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </>
    );
  }

  const eventTypeButtons = eventTypeButtonNames(levels);

  return (
    <ModalShell title={title} subtitle={subtitle} onClose={onClose} footer={footer}>
      {confirmDelete ? (
        <ConfirmDialog
          message={<>Delete &ldquo;{event?.name}&rdquo;?</>}
          error={formError}
          busy={saving}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={handleDelete}
        />
      ) : step === "view" ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Pill>{eventType}</Pill>
            {level && (
              <Pill icon={<CategoryDot levelName={level} />}>{level}</Pill>
            )}
            {isMajor && <Pill variant="gold">★ Big event</Pill>}
          </div>
          {gatherEditing && canQuickEditGathering ? (
            <div className="flex flex-col gap-2 rounded-ctl bg-canvas p-3">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Gathering type</span>
                <select
                  value={typeDraft ?? ""}
                  onChange={(e) => setTypeDraft(e.target.value as GatheringType)}
                  disabled={preacherSaving}
                  className={INPUT}
                >
                  {typeDraft === null && (
                    <option value="" disabled>
                      Not set
                    </option>
                  )}
                  {GATHERING_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Preacher name</span>
                <input
                  value={preacherDraft}
                  onChange={(e) => setPreacherDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      saveGatheringInline();
                    }
                  }}
                  disabled={preacherSaving}
                  placeholder="Add preacher"
                  autoFocus
                  className={INPUT}
                />
              </label>
              <div className="text-ui text-ink-2">
                {gatherNameIsAuto ? (
                  <>
                    Saves as &ldquo;{autoGatheringName(typeDraft ?? gatheringType, preacherDraft)}&rdquo;
                    {isRecurringSeries ? ` for ${formatDateDisplay(eventDate)} only.` : "."}
                  </>
                ) : isRecurringSeries ? (
                  `Saves preacher/type only for ${formatDateDisplay(eventDate)}.`
                ) : (
                  "Saves preacher/type."
                )}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setGatherEditing(false)} disabled={preacherSaving}>
                  Cancel
                </Button>
                <Button onClick={saveGatheringInline} loading={preacherSaving}>
                  {preacherSaving ? "Saving…" : isRecurringSeries ? `Save for ${repeatDateShort}` : "Save"}
                </Button>
              </div>
            </div>
          ) : canQuickEditGathering ? (
            <button
              type="button"
              onClick={startGatherEdit}
              title="Edit gathering type and preacher"
              className="inline-flex max-w-full items-start gap-1.5 self-start rounded-ctl break-words text-left text-title text-ink hover:underline"
            >
              {name}
              <PencilIcon className="!h-4 !w-4 mt-1.5 shrink-0 text-ink-2" />
            </button>
          ) : (
            <div className="break-words text-title text-ink">{name}</div>
          )}
          <div className="flex min-w-0 flex-col gap-1.5 break-words text-ui text-ink">
            <div>
              {formatDateDisplay(eventDate)}
              {endDate && endDate !== eventDate && <> – {formatDateDisplay(endDate)}</>}
            </div>
            {(eventTime || endTime) && (
              <div className="flex items-start gap-1.5 text-ink-2">
                <ClockIcon className="!h-4 !w-4 mt-0.5 shrink-0" />
                {formatEventTimeRange(eventTime ? `${eventTime}:00` : null, endTime ? `${endTime}:00` : null)}
              </div>
            )}
            {recurring !== "None" && (
              <div className="flex items-start gap-1.5 text-ink-2">
                <RepeatIcon className="!h-4 !w-4 mt-0.5 shrink-0" />
                Repeats {recurring}
                {repeatUntil ? ` until ${formatDateDisplay(repeatUntil)}` : ""}
              </div>
            )}
            {location && (
              <div className="flex items-start gap-1.5 text-ink-2">
                <MapPinIcon className="!h-4 !w-4 mt-0.5 shrink-0" />
                {location}
              </div>
            )}
            {owner && (
              <div className="text-ink-2">
                <span className="font-medium">Owner:</span> {owner}
              </div>
            )}
          </div>
          {eventType === "Event" &&
            (pastoralFocus.youth || pastoralFocus.poly || pastoralFocus.uni || pastoralFocus.adults) && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={LABEL}>Pastoral focus</span>
                {[
                  pastoralFocus.youth && "Youth",
                  pastoralFocus.poly && "Poly",
                  pastoralFocus.uni && "Uni",
                  pastoralFocus.adults && "Adults",
                ]
                  .filter(Boolean)
                  .map((f) => (
                    <Pill key={String(f)} variant="navy">
                      {f}
                    </Pill>
                  ))}
              </div>
            )}
          {eventType === "Gathering" && (series || preacherName || sermonTitle || theme) && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-ui">
              {series && (
                <>
                  <dt className="text-ink-2">Series</dt>
                  <dd className="min-w-0 break-words">{series}</dd>
                </>
              )}
              {preacherName && (
                <>
                  <dt className="text-ink-2">Preacher</dt>
                  <dd className="min-w-0 break-words">{preacherName}</dd>
                </>
              )}
              {sermonTitle && (
                <>
                  <dt className="text-ink-2">Sermon</dt>
                  <dd className="min-w-0 break-words">{sermonTitle}</dd>
                </>
              )}
              {theme && (
                <>
                  <dt className="text-ink-2">Theme</dt>
                  <dd className="min-w-0 break-words">{theme}</dd>
                </>
              )}
            </dl>
          )}
          {notes && (
            <div className="flex flex-col gap-1">
              <span className={`${LABEL} flex items-center gap-1`}>
                <StickyNoteIcon className="!h-3.5 !w-3.5" /> Notes
              </span>
              <DetailsText text={notes} className="rounded-ctl bg-canvas p-3 text-ui" />
            </div>
          )}
          {mode === "edit" && event && <EventChecklist event={event} ownerOptions={ownerOptions} />}
          {formError && <p className="text-body text-danger">{formError}</p>}
        </div>
      ) : step === "editScope" ? (
        <RecurringScopeDialog
          title={`Apply this change to just “${name}” on ${eventDate}, or to this and following events?`}
          optionALabel="This event only"
          optionADescription="The rest of the series is unaffected."
          optionBLabel="This and following events"
          optionBDescription="Earlier dates keep their old values."
          busy={saving}
          error={formError}
          onCancel={() => setStep("form")}
          onChooseA={() => handleEditScope("only")}
          onChooseB={() => handleEditScope("future")}
        />
      ) : step === "deleteScope" ? (
        <RecurringScopeDialog
          title={`“${event?.name}” repeats ${event?.recurring?.toLowerCase()}. Delete only ${formatDateDisplay(deleteOccurrenceTarget?.occurrenceDate ?? eventDate)}, this and following events, or every event in the series?`}
          optionALabel="This event only"
          optionADescription="Removes just this date."
          optionMidLabel="This and following events"
          optionMidDescription="Removes this date and every later one."
          onChooseMid={handleDeleteFollowing}
          optionBLabel="All events in the series"
          optionBDescription="Deletes every date, past and future. You can undo it right after."
          optionBDanger
          busy={saving}
          error={formError}
          onCancel={() => setStep("form")}
          onChooseA={handleDeleteOnlyThis}
          onChooseB={handleDelete}
        />
      ) : (
        <form id="event-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
          {formError && (
            <div role="alert" className="flex flex-col gap-2 rounded-ctl bg-danger/10 px-3 py-2 text-body text-danger">
              <p>{formError}</p>
              {conflict && onReload && (
                <div className="flex flex-col items-start gap-1">
                  <p>Your edits are still below if you want to copy them first.</p>
                  <Button type="button" size="sm" variant="ghost" loading={reloading} onClick={handleReload}>
                    Reload
                  </Button>
                </div>
              )}
            </div>
          )}
          <div className="flex gap-2" role="group" aria-label="Type">
            {(["Event", "Gathering"] as EventType[]).map((t) => (
              <Seg
                key={t}
                active={eventType === t}
                onClick={() => {
                  setEventType(t);
                  if (t === "Gathering" && !nameTouched) {
                    setName(autoGatheringName(gatheringType, preacherName));
                  }
                }}
              >
                {t}
              </Seg>
            ))}
          </div>

          {eventType === "Gathering" && (
            <>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Gathering type</span>
                <select
                  value={gatheringType}
                  onChange={(e) => handleGatheringTypeChange(e.target.value as GatheringType)}
                  className={INPUT}
                >
                  {GATHERING_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>input]:min-w-0">
                <input
                  value={series}
                  onChange={(e) => setSeries(e.target.value)}
                  placeholder="Series"
                  aria-label="Series"
                  className={INPUT}
                />
                <input
                  value={preacherName}
                  onChange={(e) => handlePreacherNameChange(e.target.value)}
                  placeholder="Preacher name"
                  aria-label="Preacher name"
                  className={INPUT}
                />
                <input
                  value={sermonTitle}
                  onChange={(e) => setSermonTitle(e.target.value)}
                  placeholder="Sermon title"
                  aria-label="Sermon title"
                  className={INPUT}
                />
                <input
                  value={theme}
                  onChange={(e) => setTheme(e.target.value)}
                  placeholder="Theme"
                  aria-label="Theme"
                  className={INPUT}
                />
              </div>
            </>
          )}

          <label className="flex flex-col gap-1">
            <input
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Event name"
              aria-label="Name"
              className="w-full border-0 border-b border-line-strong bg-transparent px-0 py-1.5 text-title text-ink placeholder:text-ink-3 focus:border-navy focus:outline-none"
              required
              autoFocus={mode === "add" && !isDuplicate}
            />
            {eventType === "Gathering" && (
              <span className="text-micro text-ink-2">
                Auto-filled. Edit if needed.
              </span>
            )}
            {reachesGroupCalendars(buildValues(name, preacherName)) && (
              <span className="text-micro text-ink-2">Titles and locations may show on group calendars.</span>
            )}
          </label>

          {eventType === "Event" && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <span className={LABEL}>Pastoral focus</span>
                <HelpTip topic="Pastoral focus">
                  Adds a prefix to the name, e.g. Youth + Poly saves as &ldquo;YP: &hellip;&rdquo;.
                </HelpTip>
              </span>
              {(
                [
                  ["youth", "Youth"],
                  ["poly", "Poly"],
                  ["uni", "Uni"],
                  ["adults", "Adults"],
                ] as Array<[keyof PastoralFocus, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={pastoralFocus[key]}
                  onClick={() => setPastoralFocus((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className={[
                    "min-h-[30px] coarse:min-h-[44px] rounded-pill px-3 text-body font-medium transition-colors duration-fast",
                    pastoralFocus[key] ? "bg-navy text-white" : "bg-fill text-ink hover:bg-line",
                  ].join(" ")}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {eventType === "Event" ? (
            <div className="flex flex-col gap-2">
              <span className={LABEL}>Category</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Category">
                {eventTypeButtons.map((cat) => (
                  <Seg key={cat} title={cat} active={level === cat} onClick={() => setLevel(cat)}>
                    <CategoryDot levelName={cat} />
                    <span className="min-w-0 truncate">{cat}</span>
                  </Seg>
                ))}
              </div>
            </div>
          ) : (
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Category</span>
              <select value={level} onChange={(e) => setLevel(e.target.value as Level)} className={INPUT}>
                {!level && (
                  <option value="" disabled>
                    — Select —
                  </option>
                )}
                {levels.map((l) => (
                  <option key={l.id} value={l.name}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {tgWarn && isTgWithoutGroup(buildValues(name, preacherName)) && (
            <div role="alert" className="flex flex-col items-start gap-2 rounded-ctl bg-gold-50 px-3 py-2 text-body text-ink">
              <p>This TG event won&rsquo;t appear in any group calendar. Tick at least one group above, or save anyway.</p>
              <Button variant="secondary" size="sm" onClick={saveDespiteTgWarning}>
                Save anyway
              </Button>
            </div>
          )}

          {isDuplicate && event && (
            <p className="text-micro text-ink-2">Copy of &ldquo;{event.name}&rdquo;</p>
          )}
          <div className="grid grid-cols-2 gap-3 [&>label]:min-w-0">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Date</span>
              <input
                ref={dateRef}
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className={`${INPUT}${sameDateAsOriginal ? " !border-warn ring-2 ring-warn/30" : ""}`}
                required
              />
              {sameDateAsOriginal && (
                <span className="text-micro font-medium text-warn">Same date as the original. Change it?</span>
              )}
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Time</span>
              <input
                type="time"
                value={eventTime}
                onChange={(e) => handleStartTimeChange(e.target.value)}
                className={INPUT}
              />
            </label>
          </div>

          {mode === "add" && isEditor && recurring === "None" && checklistTemplates.length > 0 && (
            <label className="flex flex-col gap-1">
              <span className={`${LABEL} flex items-center gap-1`}>
                <CheckSquareIcon className="!h-3.5 !w-3.5" /> Checklist (optional)
              </span>
              <select
                value={checklistTemplateId}
                onChange={(e) => setChecklistChoice(e.target.value)}
                className={INPUT}
              >
                <option value="">No checklist</option>
                {checklistTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              {suggestedTemplate && checklistTemplateId === suggestedTemplate.id && checklistChoice === null && (
                <span className="text-micro text-ink-2">Suggested for this event type.</span>
              )}
            </label>
          )}

          <div className="rounded-card border border-line">
            <button
              type="button"
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-ui font-medium text-ink"
            >
              <span>More details</span>
              <span className="flex items-center gap-2 text-ink-3">
                {!moreOpen && (
                  <span className="flex items-center gap-1.5">
                    <RepeatIcon className="!h-4 !w-4" />
                    <MapPinIcon className="!h-4 !w-4" />
                    <StickyNoteIcon className="!h-4 !w-4" />
                  </span>
                )}
                <ChevronIcon open={moreOpen} />
              </span>
            </button>
            {moreOpen && (
              <div className="flex flex-col gap-4 border-t border-line px-4 py-4">
                <div className="grid grid-cols-2 gap-3 [&>label]:min-w-0">
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>End date (multi-day)</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      min={eventDate || undefined}
                      className={INPUT}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>
                      End time{wrapsPastMidnight ? " (next day)" : ""}
                    </span>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => handleEndTimeChange(e.target.value)}
                      className={INPUT}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>Duration (min)</span>
                    <input
                      type="number"
                      min={0}
                      value={durationMinutes}
                      onChange={(e) => handleDurationChange(e.target.value)}
                      className={INPUT}
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1">
                  <span className={`${LABEL} flex items-center gap-1`}>
                    <MapPinIcon className="!h-3.5 !w-3.5" /> Location
                  </span>
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Main Hall"
                    className={INPUT}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className={LABEL}>Owner</span>
                  <input
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    maxLength={OWNER_MAX}
                    list="event-owner-options"
                    placeholder="Person responsible"
                    autoComplete="off"
                    className={INPUT}
                  />
                  <datalist id="event-owner-options">
                    {ownerOptions.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </label>

                <div className="grid grid-cols-2 gap-3 [&>label]:min-w-0">
                  <label className="flex flex-col gap-1">
                    <span className={`${LABEL} flex items-center gap-1`}>
                      <RepeatIcon className="!h-3.5 !w-3.5" /> Repeats
                    </span>
                    <select
                      value={recurring}
                      onChange={(e) => setRecurring(e.target.value as Recurring)}
                      className={INPUT}
                    >
                      {RECURRING_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r === "None" ? "Does not repeat" : r}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className={LABEL}>Repeat until</span>
                    <input
                      type="date"
                      value={repeatUntil ?? ""}
                      onChange={(e) => setRepeatUntil(e.target.value)}
                      disabled={recurring === "None"}
                      className={INPUT}
                    />
                  </label>
                </div>
                {recurring !== "None" && !repeatUntil && (
                  <p className="-mt-2 text-body text-ink-2">
                    No end date: this repeats every {recurring === "Weekly" ? "week" : recurring === "Monthly" ? "month" : "year"} until you stop it.
                  </p>
                )}

                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-2 text-body text-ink">
                    <input type="checkbox" checked={isMajor} onChange={(e) => setIsMajor(e.target.checked)} />
                    Big event
                  </label>
                  <HelpTip topic="Big event">
                    Adds a planning check to the Sunday Telegram message, up to 8 weeks before.
                  </HelpTip>
                </div>

                <label className="flex flex-col gap-1">
                  <span className={`${LABEL} flex items-center gap-1`}>
                    <StickyNoteIcon className="!h-3.5 !w-3.5" /> Notes
                  </span>
                  <AutoGrowTextarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    placeholder="Details anyone can see (optional)"
                    className={TEXTAREA}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-0.5 rounded-ctl bg-canvas p-3">
            <span className="text-micro font-medium text-ink-3">Preview</span>
            {previewLines().map((line, i) => (
              <span key={i} className={i === 0 ? "text-ui font-semibold text-ink" : "text-body text-ink-2"}>
                {line}
              </span>
            ))}
          </div>

        </form>
      )}
      {/* The dialogs above only show the message; the form has its own Reload. */}
      {conflict && onReload && (confirmDelete || step === "editScope") && (
        <div className="mt-3 flex flex-col items-start gap-1">
          <Button type="button" size="sm" variant="ghost" loading={reloading} onClick={handleReload}>
            Reload
          </Button>
        </div>
      )}
    </ModalShell>
  );
}
