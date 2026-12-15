export const MAX_COMMENT_LENGTH = 2000;

// Slack for the updated_at trigger firing a moment after insert: a comment
// counts as edited only when updated_at trails created_at by more than this.
const EDITED_GRACE_MS = 2000;

export type EditCheck =
  | { ok: true; text: string }
  | { ok: false; reason: "empty" | "unchanged" | "too_long" | "invalid" };

// Shared by the editor UI (to enable Save) and the server action (to enforce).
export function checkCommentEdit(draft: unknown, current: string): EditCheck {
  if (typeof draft !== "string") return { ok: false, reason: "invalid" };
  if (draft.length > MAX_COMMENT_LENGTH) return { ok: false, reason: "too_long" };
  const text = draft.trim();
  if (text === "") return { ok: false, reason: "empty" };
  if (text === current.trim()) return { ok: false, reason: "unchanged" };
  return { ok: true, text };
}

// updated_at is maintained by the set_updated_at trigger (migration 020); it
// is absent on a database without that migration, which just means "never edited".
export function isCommentEdited(c: { created_at: string; updated_at?: string | null }): boolean {
  if (!c.updated_at) return false;
  const created = Date.parse(c.created_at);
  const updated = Date.parse(c.updated_at);
  if (Number.isNaN(created) || Number.isNaN(updated)) return false;
  return updated - created > EDITED_GRACE_MS;
}
