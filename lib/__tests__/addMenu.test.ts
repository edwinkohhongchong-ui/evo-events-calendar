import { describe, it, expect } from "vitest";
import { addMenuMoveIndex } from "../addMenu";

describe("addMenuMoveIndex", () => {
  it("wraps with the arrow keys", () => {
    expect(addMenuMoveIndex(0, 2, "ArrowDown")).toBe(1);
    expect(addMenuMoveIndex(1, 2, "ArrowDown")).toBe(0);
    expect(addMenuMoveIndex(0, 2, "ArrowUp")).toBe(1);
    expect(addMenuMoveIndex(1, 2, "ArrowUp")).toBe(0);
  });
  it("jumps with Home/End", () => {
    expect(addMenuMoveIndex(1, 2, "Home")).toBe(0);
    expect(addMenuMoveIndex(0, 2, "End")).toBe(1);
  });
  it("ignores other keys and empty menus", () => {
    expect(addMenuMoveIndex(1, 2, "a")).toBe(1);
    expect(addMenuMoveIndex(3, 0, "ArrowDown")).toBe(0);
  });
});
