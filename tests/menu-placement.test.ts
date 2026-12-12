import { describe, expect, it } from "vitest";
import { menuShift } from "../src/renderer/menu-placement";

describe("menus open where there is room", () => {
  const page = { left: 260, right: 700 };
  it("leaves a menu that fits", () => expect(menuShift({ left: 400, right: 600 }, page)).toBe(0));
  it("moves a menu that runs under the sidebar to the right", () => expect(menuShift({ left: 180, right: 380 }, page)).toBe(88));
  it("moves a menu that runs off the right edge to the left", () => expect(menuShift({ left: 600, right: 800 }, page)).toBe(-108));
  it("pins a menu wider than the page to its left edge", () => expect(menuShift({ left: 100, right: 700 }, page)).toBe(168));
});
