// Pure placement maths for HelpTip bubbles (components/HelpTip.tsx): keeps the
// bubble inside the viewport (down to a 375px phone) and flips it above the
// trigger when there is no room below.
export interface TipAnchor {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface TipPlacement {
  left: number;
  top: number;
  width: number;
  side: "above" | "below";
}

export const TIP_MAX_WIDTH = 288; // 18rem
export const TIP_MARGIN = 8; // min gap to the viewport edge
export const TIP_GAP = 6; // gap between trigger and bubble

/** Bubble width: 18rem, but never wider than the viewport minus both margins. */
export function tipWidth(viewportW: number): number {
  return Math.max(0, Math.min(TIP_MAX_WIDTH, viewportW - TIP_MARGIN * 2));
}

export function placeTip(
  anchor: TipAnchor,
  tipHeight: number,
  viewport: { w: number; h: number }
): TipPlacement {
  const width = tipWidth(viewport.w);
  // Centre on the trigger, then clamp horizontally.
  const centre = (anchor.left + anchor.right) / 2;
  const left = Math.max(TIP_MARGIN, Math.min(centre - width / 2, viewport.w - width - TIP_MARGIN));
  const spaceBelow = viewport.h - anchor.bottom - TIP_GAP - TIP_MARGIN;
  const spaceAbove = anchor.top - TIP_GAP - TIP_MARGIN;
  const above = tipHeight > spaceBelow && spaceAbove > spaceBelow;
  const rawTop = above ? anchor.top - TIP_GAP - tipHeight : anchor.bottom + TIP_GAP;
  const top = Math.max(TIP_MARGIN, Math.min(rawTop, viewport.h - tipHeight - TIP_MARGIN));
  return { left, top, width, side: above ? "above" : "below" };
}
