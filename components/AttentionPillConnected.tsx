"use client";

import type { OpenChecklistRow } from "@/lib/types";
import { useOpenEvent } from "@/lib/openEventContext";
import AttentionPill from "./AttentionPill";

export default function AttentionPillConnected({ rows }: { rows: OpenChecklistRow[] }) {
  const onOpenEvent = useOpenEvent();
  if (!onOpenEvent) return null;
  return <AttentionPill rows={rows} onOpenEvent={onOpenEvent} />;
}
