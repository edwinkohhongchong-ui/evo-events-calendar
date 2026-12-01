// Phone "+" menu (Event / Season): roving focus for the two-item menu.
// ArrowDown/ArrowUp wrap, Home/End jump, anything else keeps the index.
export function addMenuMoveIndex(index: number, count: number, key: string): number {
  if (count <= 0) return 0;
  switch (key) {
    case "ArrowDown": return (index + 1) % count;
    case "ArrowUp": return (index - 1 + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return index;
  }
}

/** Phones are below Tailwind's `sm` breakpoint (640px). */
export const PHONE_QUERY = "(max-width: 639px)";
