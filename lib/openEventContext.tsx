"use client";

import { createContext, useContext } from "react";
import type { EventRow } from "./types";

// Lets a server-streamed child (the overdue pill) open the board's event
// editor without the board having to receive the pill's data as a prop.
export const OpenEventContext = createContext<((event: EventRow) => void) | null>(null);

export function useOpenEvent() {
  return useContext(OpenEventContext);
}
