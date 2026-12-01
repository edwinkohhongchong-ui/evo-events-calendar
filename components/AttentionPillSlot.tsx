import { getOpenChecklistRows } from "@/lib/data";
import AttentionPillConnected from "./AttentionPillConnected";

// Reads its own rows so a caller can put it in <Suspense> and let the calendar
// render without waiting for this (the slowest query on the page). Silent when
// nothing is open, same as before.
export default async function AttentionPillSlot() {
  const rows = await getOpenChecklistRows();
  if (rows.length === 0) return null;
  return <AttentionPillConnected rows={rows} />;
}
