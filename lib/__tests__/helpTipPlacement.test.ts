import { describe, it, expect } from "vitest";
import { placeTip, tipWidth, TIP_MARGIN } from "../helpTipPlacement";

const anchor = (left: number, top: number) => ({ left, right: left + 20, top, bottom: top + 20 });

describe("helpTipPlacement", () => {
  it("caps the width at 18rem and shrinks it on a 375px phone", () => {
    expect(tipWidth(1280)).toBe(288);
    expect(tipWidth(375)).toBe(288);
    expect(tipWidth(280)).toBe(264);
  });
  it("places below and centred when there is room", () => {
    const p = placeTip(anchor(500, 100), 80, { w: 1280, h: 800 });
    expect(p.side).toBe("below");
    expect(p.top).toBe(126);
    expect(p.left).toBe(510 - 144);
  });
  it("clamps to the left and right viewport edges", () => {
    expect(placeTip(anchor(0, 100), 80, { w: 375, h: 800 }).left).toBe(TIP_MARGIN);
    const r = placeTip(anchor(360, 100), 80, { w: 375, h: 800 });
    expect(r.left + r.width).toBe(375 - TIP_MARGIN);
  });
  it("flips above when it would overflow the bottom and there is more room above", () => {
    const p = placeTip(anchor(100, 700), 120, { w: 800, h: 760 });
    expect(p.side).toBe("above");
    expect(p.top).toBe(700 - 6 - 120);
  });
  it("never starts above the viewport, even for a bubble taller than the screen", () => {
    expect(placeTip(anchor(100, 20), 500, { w: 800, h: 400 }).top).toBe(TIP_MARGIN);
  });
});
