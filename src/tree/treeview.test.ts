import { describe, expect, it } from "vitest";
import { NODE_W } from "./layout";
import {
  MAX_SCALE,
  panBy,
  treeKeyAction,
  yearsLine,
  zoomAtPoint,
} from "./treeview";

describe("treeKeyAction", () => {
  it("maps arrow keys to one-node-width pans", () => {
    expect(treeKeyAction("ArrowLeft", {})).toEqual({
      type: "pan",
      dx: NODE_W,
      dy: 0,
    });
    expect(treeKeyAction("ArrowRight", {})).toEqual({
      type: "pan",
      dx: -NODE_W,
      dy: 0,
    });
    expect(treeKeyAction("ArrowUp", {})).toEqual({
      type: "pan",
      dx: 0,
      dy: NODE_W,
    });
    expect(treeKeyAction("ArrowDown", {})).toEqual({
      type: "pan",
      dx: 0,
      dy: -NODE_W,
    });
  });

  it("uses a larger step with shift", () => {
    expect(treeKeyAction("ArrowLeft", { shift: true })).toEqual({
      type: "pan",
      dx: NODE_W * 4,
      dy: 0,
    });
    expect(treeKeyAction("ArrowDown", { shift: true })).toEqual({
      type: "pan",
      dx: 0,
      dy: -NODE_W * 4,
    });
  });

  it("maps + and = to zoom in, - and _ to zoom out", () => {
    expect(treeKeyAction("+", {})).toEqual({ type: "zoom-in" });
    expect(treeKeyAction("=", {})).toEqual({ type: "zoom-in" });
    expect(treeKeyAction("-", {})).toEqual({ type: "zoom-out" });
    expect(treeKeyAction("_", {})).toEqual({ type: "zoom-out" });
  });

  it("maps 0 to fit", () => {
    expect(treeKeyAction("0", {})).toEqual({ type: "fit" });
  });

  it("maps Enter and Space to select", () => {
    expect(treeKeyAction("Enter", {})).toEqual({ type: "select" });
    expect(treeKeyAction(" ", {})).toEqual({ type: "select" });
  });

  it("ignores unknown keys", () => {
    for (const key of ["a", "Tab", "Escape", "", "F1"]) {
      expect(treeKeyAction(key, {})).toBeNull();
    }
  });
});

describe("zoomAtPoint", () => {
  it("keeps the world point under the cursor fixed", () => {
    const t = { x: 10, y: 20, scale: 1 };
    const px = 100;
    const py = 150;
    const world = { x: (px - t.x) / t.scale, y: (py - t.y) / t.scale };
    const zoomed = zoomAtPoint(t, 2, px, py);
    expect(zoomed.scale).toBe(2);
    // Screen position of the same world point must not move.
    expect(world.x * zoomed.scale + zoomed.x).toBeCloseTo(px, 9);
    expect(world.y * zoomed.scale + zoomed.y).toBeCloseTo(py, 9);
  });

  it("keeps the point fixed when zooming out too", () => {
    const t = { x: -40, y: 55, scale: 1.7 };
    const zoomed = zoomAtPoint(t, 1 / 1.1, 321, 123);
    const world = { x: (321 - t.x) / t.scale, y: (123 - t.y) / t.scale };
    expect(world.x * zoomed.scale + zoomed.x).toBeCloseTo(321, 9);
    expect(world.y * zoomed.scale + zoomed.y).toBeCloseTo(123, 9);
  });

  it("clamps the scale", () => {
    expect(zoomAtPoint({ x: 0, y: 0, scale: MAX_SCALE }, 2, 0, 0).scale).toBe(
      MAX_SCALE,
    );
    expect(zoomAtPoint({ x: 0, y: 0, scale: 0.3 }, 0.01, 0, 0).scale).toBe(
      0.2,
    );
  });
});

describe("panBy", () => {
  it("translates by the drag offset", () => {
    const t = { x: 10, y: 20, scale: 2 };
    expect(panBy(t, -15, 7)).toEqual({ x: -5, y: 27, scale: 2 });
  });
});

describe("yearsLine", () => {
  it("shows birth and death years when both exist", () => {
    expect(yearsLine("12 MAY 1890", "3 JAN 1955")).toBe("1890–1955");
  });

  it("shows only what exists", () => {
    expect(yearsLine("1890", "")).toBe("b. 1890");
    expect(yearsLine("", "1955")).toBe("d. 1955");
    expect(yearsLine("", "")).toBe("");
  });
});