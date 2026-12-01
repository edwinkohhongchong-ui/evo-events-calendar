import { getGeneralComments, getMonthComments } from "@/lib/data";
import NotesPanel from "./NotesPanel";

// Server wrappers that read their own comments, so a caller can put each one in
// a <Suspense> and let the rest of the page render without waiting for notes.
// Callers must only render these for Editors: a Viewer never receives note text.

export async function GeneralNotesPanel() {
  const comments = await getGeneralComments();
  return (
    <NotesPanel
      title="General Notes"
      subtitle="Every month"
      placeholder="Add a note…"
      scope="general"
      comments={comments}
    />
  );
}

export async function MonthNotesPanel({ year, month }: { year: number; month: number }) {
  const comments = await getMonthComments(year, month);
  return (
    <NotesPanel
      title="Month Notes"
      subtitle="This month only"
      placeholder="Add a note for this month…"
      scope="month"
      year={year}
      month={month}
      comments={comments}
    />
  );
}

// Quiet stand-in while a notes panel streams in; keeps the side column from jumping.
export function NotesPanelFallback() {
  return <div aria-hidden="true" className="h-32 animate-pulse rounded-card bg-surface" />;
}
