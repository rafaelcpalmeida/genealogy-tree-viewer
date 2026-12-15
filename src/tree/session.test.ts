import { describe, expect, it } from "vitest";
import type { KinshipDiagram, KinshipNode } from "./kinship";
import { NODE_W, familyBusPlan, type PositionedNode } from "./layout";
import {
  MAX_SCALE,
  MIN_SCALE,
  PHONE_OPEN_SCALE,
  applyOffsets,
  createSession,
  fitTransform,
  initialTransform,
  nextInstructionsId,
  panBy,
  panToFitRect,
  pinchZoom,
  rovingTarget,
  treeKeyAction,
  yearsLine,
  wheelZoomFactor,
  zoomAtPoint,
  type DragOffset,
  type RovingNode,
} from "./session";

function node(
  id: string,
  generation: number,
  x: number,
  y: number,
): RovingNode {
  return { id, generation, x, y };
}

function positioned(id: string, x: number, y: number): PositionedNode {
  const person: KinshipNode["person"] = {
    id,
    name: id,
    sex: "U",
    birthPlace: "",
    birthDate: "",
    deathPlace: "",
    deathDate: "",
    familyAsChild: "",
    familiesAsSpouse: [],
  };
  return { node: { id, person, generation: 0, role: "root" }, x, y };
}

describe("treeKeyAction", () => {
  it("maps arrow keys to roving focus movement", () => {
    expect(treeKeyAction("ArrowLeft")).toEqual({
      type: "roving",
      direction: "ArrowLeft",
    });
    expect(treeKeyAction("ArrowRight")).toEqual({
      type: "roving",
      direction: "ArrowRight",
    });
    expect(treeKeyAction("ArrowUp")).toEqual({
      type: "roving",
      direction: "ArrowUp",
    });
    expect(treeKeyAction("ArrowDown")).toEqual({
      type: "roving",
      direction: "ArrowDown",
    });
  });

  it("maps + and = to zoom in, - and _ to zoom out", () => {
    expect(treeKeyAction("+")).toEqual({ type: "zoom-in" });
    expect(treeKeyAction("=")).toEqual({ type: "zoom-in" });
    expect(treeKeyAction("-")).toEqual({ type: "zoom-out" });
    expect(treeKeyAction("_")).toEqual({ type: "zoom-out" });
  });

  it("maps 0 to fit", () => {
    expect(treeKeyAction("0")).toEqual({ type: "fit" });
  });

  it("maps Enter and Space to select", () => {
    expect(treeKeyAction("Enter")).toEqual({ type: "select" });
    expect(treeKeyAction(" ")).toEqual({ type: "select" });
  });

  it("ignores unknown keys", () => {
    for (const key of ["a", "Tab", "Escape", "", "F1"]) {
      expect(treeKeyAction(key)).toBeNull();
    }
  });
});

describe("rovingTarget", () => {
  // Two generations: parents at gen 0 (y=0), children at gen 1 (y=140).
  const nodes: RovingNode[] = [
    node("dad", 0, 0, 0),
    node("mom", 0, 184, 0),
    node("kid-a", 1, 0, 140),
    node("kid-b", 1, 200, 140),
    node("kid-c", 1, 400, 140),
  ];

  it("Left/Right move within the same generation row", () => {
    expect(rovingTarget(nodes, "dad", "ArrowRight")).toBe("mom");
    expect(rovingTarget(nodes, "mom", "ArrowLeft")).toBe("dad");
    expect(rovingTarget(nodes, "kid-b", "ArrowRight")).toBe("kid-c");
    expect(rovingTarget(nodes, "kid-c", "ArrowLeft")).toBe("kid-b");
  });

  it("returns null at the row ends", () => {
    expect(rovingTarget(nodes, "dad", "ArrowLeft")).toBeNull();
    expect(rovingTarget(nodes, "mom", "ArrowRight")).toBeNull();
    expect(rovingTarget(nodes, "kid-c", "ArrowRight")).toBeNull();
    expect(rovingTarget(nodes, "kid-a", "ArrowLeft")).toBeNull();
  });

  it("Up/Down move to the nearest node in the row above/below", () => {
    // kid-a center is at 80, closest to dad (center 80) over mom (264).
    expect(rovingTarget(nodes, "kid-a", "ArrowUp")).toBe("dad");
    expect(rovingTarget(nodes, "kid-c", "ArrowUp")).toBe("mom");
    expect(rovingTarget(nodes, "dad", "ArrowDown")).toBe("kid-a");
    expect(rovingTarget(nodes, "mom", "ArrowDown")).toBe("kid-b");
  });

  it("breaks Up/Down ties by row order", () => {
    // Both parents equidistant from a centered child; first in input order wins.
    const tied: RovingNode[] = [
      node("left", 0, 0, 0),
      node("right", 0, 184, 0),
      node("child", 1, 92, 140), // Center at 172: equidistant from both parents.
    ];
    expect(rovingTarget(tied, "child", "ArrowUp")).toBe("left");
    // Reverse input order flips the tie-break.
    expect(rovingTarget([...tied].reverse(), "child", "ArrowUp")).toBe("right");
  });

  it("returns null when no node exists in the direction", () => {
    // Top generation has nothing above.
    expect(rovingTarget(nodes, "dad", "ArrowUp")).toBeNull();
    expect(rovingTarget(nodes, "mom", "ArrowUp")).toBeNull();
    expect(rovingTarget([nodes[0]], "solo", "ArrowDown")).toBeNull();
  });

  it("returns null for an unknown current id", () => {
    expect(rovingTarget(nodes, "nobody", "ArrowRight")).toBeNull();
  });
});

describe("panToFitRect", () => {
  it("leaves the transform unchanged when the rect is already visible", () => {
    const t = { x: 0, y: 0, scale: 1 };
    const rect = { x: 10, y: 10, width: 20, height: 20 };
    expect(panToFitRect(t, rect, 800, 600)).toBe(t);
  });

  it("pans minimally right when the rect sticks out left", () => {
    const t = { x: -50, y: 0, scale: 1 };
    const rect = { x: 0, y: 0, width: 20, height: 20 };
    const panned = panToFitRect(t, rect, 800, 600);
    expect(panned.x).toBe(0);
    expect(panned.y).toBe(0);
    expect(panned.scale).toBe(1);
  });

  it("pans minimally left when the rect sticks out right", () => {
    const t = { x: 700, y: 0, scale: 1 };
    const rect = { x: 0, y: 0, width: 160, height: 60 };
    const panned = panToFitRect(t, rect, 800, 600);
    expect(panned.x).toBe(700 + (800 - (700 + 160)));
    expect(panned.y).toBe(0);
  });

  it("accounts for scale in both directions", () => {
    const t = { x: 0, y: 0, scale: 2 };
    const rect = { x: 390, y: 290, width: 20, height: 20 };
    const panned = panToFitRect(t, rect, 800, 600);
    // Screen rect is (780, 580)–(820, 620): needs 20 left, 20 up.
    expect(panned.x).toBe(-20);
    expect(panned.y).toBe(-20);
  });

  it("pans up when the rect is above the view", () => {
    const t = { x: 0, y: -70, scale: 1 };
    const rect = { x: 0, y: 0, width: 20, height: 20 };
    expect(panToFitRect(t, rect, 800, 600).y).toBe(0);
  });
});

describe("fitTransform", () => {
  // Two side-by-side node rects spanning 424x76.
  const nodes = [
    { x: 0, y: 0, width: 200, height: 76 },
    { x: 224, y: 0, width: 200, height: 76 },
  ];

  it("centers the given rects at a scale that fits (max 1)", () => {
    const t = fitTransform(nodes, 800, 600);
    expect(t.scale).toBe(1);
    expect(t.x).toBe((800 - 424) / 2);
    expect(t.y).toBe((600 - 76) / 2);
  });

  it("fits a rect that extends beyond the nodes", () => {
    // A rect wider than the node rects forces a smaller fit scale, and the
    // rect ends up centered in the viewport.
    const wide = { x: -16, y: -16, width: 800, height: 108 };
    const t = fitTransform([wide], 800, 600);
    // (800 - 2 * GAP_X) / 800 with GAP_X = 24.
    expect(t.scale).toBe(752 / 800);
    expect(t.x + (wide.x + wide.width / 2) * t.scale).toBeCloseTo(400, 9);
    expect(t.y + (wide.y + wide.height / 2) * t.scale).toBeCloseTo(300, 9);
  });

  it("returns the identity transform for no rects", () => {
    expect(fitTransform([], 800, 600)).toEqual({ x: 0, y: 0, scale: 1 });
  });
});

describe("initialTransform", () => {
  const root = { x: 100, y: 200, width: 200, height: 76 };

  it("opens phones at a readable 0.9 scale centred on the root", () => {
    const t = initialTransform([root], root, 390, 844, true);
    expect(t.scale).toBe(PHONE_OPEN_SCALE);
    expect(t.scale).toBeGreaterThanOrEqual(0.75);
    // The root card's centre lands in the middle of the viewport.
    expect(t.x + (root.x + 100) * t.scale).toBeCloseTo(390 / 2, 9);
    expect(t.y + (root.y + 38) * t.scale).toBeCloseTo(844 / 2, 9);
  });

  it("fits the whole tree on desktop, capped at scale 1", () => {
    // An eight-row spine taller than a 1440x900 viewport: the fit scale
    // drops below 1 so no row is cut, and the whole spine stays inside.
    const rects = Array.from({ length: 8 }, (_, i) => ({
      x: 0,
      y: i * 156,
      width: 200,
      height: 76,
    }));
    const t = initialTransform(rects, rects[4], 1440, 900, false);
    expect(t.scale).toBeLessThan(1);
    expect(t.y).toBeGreaterThanOrEqual(0);
    expect(t.y + (7 * 156 + 76) * t.scale).toBeLessThanOrEqual(900);
  });

  it("never upscales the desktop fit past scale 1", () => {
    const t = initialTransform([root], root, 2000, 1400, false);
    expect(t.scale).toBe(1);
    // Small tree, big viewport: the rect ends up centred by the fit.
    expect(t.x + (root.x + 100)).toBeCloseTo(2000 / 2, 9);
    expect(t.y + (root.y + 38)).toBeCloseTo(1400 / 2, 9);
  });

  it("falls back to the fit when there are no rects", () => {
    expect(initialTransform([], null, 800, 600, false)).toEqual({
      x: 0,
      y: 0,
      scale: 1,
    });
  });

  it("falls back to the fit on phones without a root", () => {
    expect(initialTransform([], null, 390, 844, true)).toEqual({
      x: 0,
      y: 0,
      scale: 1,
    });
  });
});

describe("nextInstructionsId", () => {
  it("returns unique ids for successive renders", () => {
    const first = nextInstructionsId();
    const second = nextInstructionsId();
    expect(first).not.toBe(second);
    expect(first.startsWith("tree-keyboard-instructions")).toBe(true);
    expect(second.startsWith("tree-keyboard-instructions")).toBe(true);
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

describe("wheelZoomFactor", () => {
  it("gives small deltas a near-1 factor", () => {
    expect(wheelZoomFactor(-2)).toBeCloseTo(Math.exp(0.004), 12);
    expect(wheelZoomFactor(2)).toBeCloseTo(Math.exp(-0.004), 12);
  });

  it("clamps large deltas at 0.8 and 1.25", () => {
    expect(wheelZoomFactor(-10000)).toBe(1.25);
    expect(wheelZoomFactor(10000)).toBe(0.8);
    expect(wheelZoomFactor(-100000)).toBe(1.25);
    expect(wheelZoomFactor(100000)).toBe(0.8);
  });

  it("zooms in for negative deltaY and out for positive", () => {
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
    expect(wheelZoomFactor(0)).toBe(1);
  });
});

describe("panBy", () => {
  it("translates by the drag offset", () => {
    const t = { x: 10, y: 20, scale: 2 };
    expect(panBy(t, -15, 7)).toEqual({ x: -5, y: 27, scale: 2 });
  });
});

describe("pinchZoom", () => {
  it("scales by the pointer distance ratio about the midpoint", () => {
    const t = { x: 10, y: -5, scale: 1 };
    const mid = { x: 100, y: 80 };
    const zoomed = pinchZoom(t, 200, 100, mid.x, mid.y);
    expect(zoomed.scale).toBe(2);
    // The world point under the midpoint stays fixed.
    const wx = (mid.x - t.x) / t.scale;
    const wy = (mid.y - t.y) / t.scale;
    expect(mid.x - wx * zoomed.scale).toBeCloseTo(zoomed.x);
    expect(mid.y - wy * zoomed.scale).toBeCloseTo(zoomed.y);
  });

  it("shrinks when the fingers come together", () => {
    const t = { x: 0, y: 0, scale: 2 };
    const zoomed = pinchZoom(t, 50, 100, 40, 40);
    expect(zoomed.scale).toBe(1);
  });

  it("clamps to the scale bounds", () => {
    const t = { x: 0, y: 0, scale: MAX_SCALE };
    expect(pinchZoom(t, 200, 100, 0, 0).scale).toBe(MAX_SCALE);
    expect(
      pinchZoom({ x: 0, y: 0, scale: 0.3 }, 10, 100, 0, 0).scale,
    ).toBe(MIN_SCALE);
  });

  it("leaves the transform unchanged on a degenerate old distance", () => {
    const t = { x: 10, y: 20, scale: 2 };
    expect(pinchZoom(t, 10, 0, 5, 5)).toEqual(t);
    expect(pinchZoom(t, 0, 10, 5, 5)).toEqual(t);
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

describe("applyOffsets", () => {
  it("adds the per-person offset to the looked-up position", () => {
    const positions = [positioned("a", 100, 200), positioned("b", 400, 200)];
    const offsets = new Map<string, DragOffset>([["a", { dx: 30, dy: -15 }]]);
    const result = applyOffsets(positions, offsets);
    expect(result[0].x).toBe(130);
    expect(result[0].y).toBe(185);
    // People without an offset keep their base position.
    expect(result[1].x).toBe(400);
    expect(result[1].y).toBe(200);
  });

  it("without offsets every position is unchanged", () => {
    const positions = [positioned("a", 10, 20), positioned("b", 30, 40)];
    expect(applyOffsets(positions, new Map())).toEqual(positions);
  });

  it("offset positions feed edge routing: a dragged child moves its edge end", () => {
    // Parent above (generation 0), child below (generation 1), aligned so
    // the parent-child edge is a single direct vertical line. Dragging the
    // child right shifts the edge's lower endpoint with it.
    const parent = { ...positioned("p", 0, 0) };
    const childBase = { ...positioned("c", 0, 0), node: { ...positioned("c", 0, 0).node, generation: 1 } };
    const edges = [{ from: "c", to: "p", kind: "parent" as const }];
    const childDragged = {
      ...childBase,
      x: childBase.x + 100,
    };
    const basePlan = familyBusPlan([parent, childBase], edges);
    const dragPlan = familyBusPlan([parent, childDragged], edges);
    // Aligned: one direct line at the shared center; dragged: the child's
    // drop endpoint x follows the offset.
    expect(basePlan.direct).toHaveLength(1);
    expect(basePlan.direct[0].x).toBe(NODE_W / 2);
    expect(dragPlan.direct).toHaveLength(0);
    expect(dragPlan.buses[0].drops[0].x).toBe(100 + NODE_W / 2);
  });
});
// ---- Session interface tests ---------------------------------------------
// jsdom is not a dependency here, so these tests drive the session through
// a hand-rolled stub covering exactly the DOM surface the session uses;
// browser-level behaviour stays in the e2e suite.

interface StubEvent {
  type: string;
  pointerId?: number;
  clientX?: number;
  clientY?: number;
  key?: string;
  deltaY?: number;
  preventDefault(): void;
  stopPropagation(): void;
}

type StubEventInit = Partial<
  Pick<StubEvent, "pointerId" | "clientX" | "clientY" | "key" | "deltaY">
>;

class StubElement {
  readonly tagName: string;
  readonly attrs = new Map<string, string>();
  readonly style: Record<string, string> = {};
  readonly children: StubElement[] = [];
  readonly listeners = new Map<string, Array<(e: StubEvent) => void>>();
  readonly classes = new Set<string>();
  parent: StubElement | null = null;
  text = "";
  clientWidth = 800;
  clientHeight = 600;

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  readonly classList = {
    add: (name: string) => this.classes.add(name),
    remove: (name: string) => this.classes.delete(name),
  };

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  set textContent(value: string) {
    this.text = value;
    // Clearing text drops children, like the real DOM.
    if (value === "") this.children.length = 0;
  }

  get textContent(): string {
    return this.text;
  }

  append(...nodes: StubElement[]): void {
    for (const n of nodes) {
      n.parent = this;
      this.children.push(n);
    }
  }

  addEventListener(type: string, fn: (e: StubEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  getBoundingClientRect(): DOMRect {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: this.clientWidth,
      bottom: this.clientHeight,
      width: this.clientWidth,
      height: this.clientHeight,
      toJSON: () => ({}),
    };
  }

  setPointerCapture(): void {}
  releasePointerCapture(): void {}

  focus(): void {
    const prev = stubDocument.activeElement;
    if (prev && prev !== this) prev.dispatch("blur");
    stubDocument.activeElement = this;
    this.dispatch("focus");
  }

  /** Dispatch on this element, then bubble to parents unless stopped. */
  dispatch(type: string, init: StubEventInit = {}): StubEvent {
    let stopped = false;
    const e: StubEvent = {
      type,
      ...init,
      preventDefault: () => {},
      stopPropagation: () => {
        stopped = true;
      },
    };
    const fire = (node: StubElement | null): void => {
      if (!node || stopped) return;
      for (const fn of [...(node.listeners.get(type) ?? [])]) fn(e);
      fire(node.parent);
    };
    fire(this);
    return e;
  }

  /** Depth-first search over the subtree, matching on attributes. */
  findAll(pred: (el: StubElement) => boolean): StubElement[] {
    const out: StubElement[] = [];
    const walk = (el: StubElement): void => {
      if (pred(el)) out.push(el);
      for (const c of el.children) walk(c);
    };
    walk(this);
    return out;
  }
}

const stubDocument = {
  activeElement: null as StubElement | null,
  body: new StubElement("body"),
  createElement: (tag: string): StubElement => new StubElement(tag),
  createElementNS: (_ns: string, tag: string): StubElement =>
    new StubElement(tag),
};

// Install the stub DOM for this file: the session only touches document,
// window.matchMedia and rAF, all installed here.
{
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = stubDocument;
  g.window = { matchMedia: () => ({ matches: false }) };
}
let rafQueue: FrameRequestCallback[] = [];
globalThis.requestAnimationFrame = (cb: FrameRequestCallback): number => {
  rafQueue.push(cb);
  return rafQueue.length;
};
globalThis.cancelAnimationFrame = (): void => {
  rafQueue = [];
};
/** Run pending animation-frame callbacks, like a frame boundary. */
function flushFrames(): void {
  const queue = rafQueue;
  rafQueue = [];
  for (const cb of queue) cb(0);
}

function person(id: string, name: string): KinshipNode["person"] {
  return {
    id,
    name,
    sex: "U",
    birthPlace: "",
    birthDate: "",
    deathPlace: "",
    deathDate: "",
    familyAsChild: "",
    familiesAsSpouse: [],
  };
}

// Root + spouse on generation 0, one child below: small enough to assert
// on, with a spouse link and parent-child edges for the redraw path.
const STUB_DIAGRAM: KinshipDiagram = {
  nodes: [
    { id: "root", person: person("root", "Root Person"), generation: 0, role: "root" },
    { id: "spouse", person: person("spouse", "Spouse Person"), generation: 0, role: "spouse" },
    { id: "kid", person: person("kid", "Kid Person"), generation: 1, role: "descendant" },
  ],
  edges: [
    { from: "root", to: "spouse", kind: "spouse" },
    { from: "kid", to: "root", kind: "parent" },
    { from: "kid", to: "spouse", kind: "parent" },
  ],
};

function setupSession(): {
  container: StubElement;
  session: ReturnType<typeof createSession>;
  selected: string[];
  focused: string[];
} {
  rafQueue = [];
  stubDocument.activeElement = null;
  stubDocument.body.classes.clear();
  const container = new StubElement("div");
  const selected: string[] = [];
  const focused: string[] = [];
  const session = createSession(container as unknown as HTMLElement, {
    onSelect: (id) => selected.push(id),
    onFocus: (id) => focused.push(id),
  });
  return { container, session, selected, focused };
}

function svgOf(container: StubElement): StubElement {
  const svg = container.children.find((c) => c.tagName === "svg");
  if (!svg) throw new Error("no svg rendered");
  return svg;
}

function viewportOf(container: StubElement): StubElement {
  return svgOf(container).children[0];
}

function nodeGroups(container: StubElement): StubElement[] {
  return svgOf(container).findAll((el) => el.attrs.get("role") === "button");
}

function groupFor(container: StubElement, id: string): StubElement {
  const g = nodeGroups(container).find((el) =>
    (el.attrs.get("aria-label") ?? "").startsWith(id),
  );
  if (!g) throw new Error(`no node group for ${id}`);
  return g;
}

function viewTransform(viewport: StubElement): {
  x: number;
  y: number;
  scale: number;
} {
  const m = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/.exec(
    viewport.getAttribute("transform") ?? "",
  );
  if (!m) throw new Error("no viewport transform");
  return { x: Number(m[1]), y: Number(m[2]), scale: Number(m[3]) };
}

describe("TreeSession interface", () => {
  it("renders nodes with exactly one tabbable node and selects through the interface", () => {
    const { container, session, selected } = setupSession();
    session.render(STUB_DIAGRAM);
    expect(nodeGroups(container)).toHaveLength(3);
    const tabbable = nodeGroups(container).filter(
      (g) => g.getAttribute("tabindex") === "0",
    );
    expect(tabbable).toHaveLength(1);
    session.select("kid");
    expect(selected).toEqual(["kid"]);
    expect(groupFor(container, "Kid").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(groupFor(container, "Root").getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("zoomIn/zoomOut change the scale and fit() returns to the cold-open fit", () => {
    const { container, session } = setupSession();
    session.render(STUB_DIAGRAM);
    const viewport = viewportOf(container);
    const opened = viewTransform(viewport).scale;
    session.zoomIn();
    expect(viewTransform(viewport).scale).toBeGreaterThan(opened);
    session.zoomIn();
    expect(viewTransform(viewport).scale).toBeGreaterThan(opened);
    session.fit();
    expect(viewTransform(viewport).scale).toBeCloseTo(opened, 9);
    session.zoomOut();
    expect(viewTransform(viewport).scale).toBeLessThan(opened);
  });

  it("zoom and fit before render are harmless no-ops", () => {
    const { container, session } = setupSession();
    session.zoomIn();
    session.zoomOut();
    session.fit();
    // Still usable afterwards.
    session.render(STUB_DIAGRAM);
    expect(nodeGroups(container)).toHaveLength(3);
  });

  it("wheel zoom keeps the world point under the cursor fixed", () => {
    const { container, session } = setupSession();
    session.render(STUB_DIAGRAM);
    const viewport = viewportOf(container);
    const before = viewTransform(viewport);
    const px = 250;
    const py = 180;
    // Negative deltaY zooms in toward the cursor point.
    svgOf(container).dispatch("wheel", {
      clientX: px,
      clientY: py,
      deltaY: -100,
    });
    const after = viewTransform(viewport);
    expect(after.scale).toBeGreaterThan(before.scale);
    // The world point under the cursor did not move on screen.
    const wx = (px - before.x) / before.scale;
    const wy = (py - before.y) / before.scale;
    expect(wx * after.scale + after.x).toBeCloseTo(px, 6);
    expect(wy * after.scale + after.y).toBeCloseTo(py, 6);
  });

  it("pointer drag pans the canvas and pointerup ends it", () => {
    const { container, session } = setupSession();
    session.render(STUB_DIAGRAM);
    const viewport = viewportOf(container);
    const before = viewTransform(viewport);
    const svg = svgOf(container);
    svg.dispatch("pointerdown", { pointerId: 1, clientX: 100, clientY: 100 });
    svg.dispatch("pointermove", { pointerId: 1, clientX: 140, clientY: 130 });
    const panned = viewTransform(viewport);
    expect(panned.x).toBeCloseTo(before.x + 40, 9);
    expect(panned.y).toBeCloseTo(before.y + 30, 9);
    expect(panned.scale).toBe(before.scale);
    // After pointerup, further moves do not pan.
    svg.dispatch("pointerup", { pointerId: 1 });
    svg.dispatch("pointermove", { pointerId: 1, clientX: 300, clientY: 300 });
    expect(viewTransform(viewport).x).toBeCloseTo(panned.x, 9);
  });

  it("two pointers pinch-zoom about their midpoint", () => {
    const { container, session } = setupSession();
    session.render(STUB_DIAGRAM);
    const viewport = viewportOf(container);
    const before = viewTransform(viewport);
    const svg = svgOf(container);
    svg.dispatch("pointerdown", { pointerId: 1, clientX: 100, clientY: 100 });
    svg.dispatch("pointerdown", { pointerId: 2, clientX: 200, clientY: 100 });
    // Fingers apart: distance 100 -> 150 about the midpoint (125, 100).
    svg.dispatch("pointermove", { pointerId: 1, clientX: 50, clientY: 100 });
    const pinched = viewTransform(viewport);
    expect(pinched.scale).toBeGreaterThan(before.scale);
    // The world point under the pinch midpoint stays put.
    const wx = (125 - before.x) / before.scale;
    expect(125 - wx * pinched.scale).toBeCloseTo(pinched.x, 6);
    svg.dispatch("pointerup", { pointerId: 1 });
    svg.dispatch("pointerup", { pointerId: 2 });
  });

  it("a node drag moves the card, keeps the viewport, and suppresses the click", () => {
    const { container, session, selected } = setupSession();
    session.render(STUB_DIAGRAM);
    const viewport = viewportOf(container);
    const beforeView = viewTransform(viewport);
    const kid = groupFor(container, "Kid");
    const beforeTranslate = kid.getAttribute("transform") ?? "";
    // Node drag: pointer events on the card itself.
    kid.dispatch("pointerdown", { pointerId: 7, clientX: 200, clientY: 300 });
    kid.dispatch("pointermove", { pointerId: 7, clientX: 260, clientY: 300 });
    flushFrames();
    const afterTranslate = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
      kid.getAttribute("transform") ?? "",
    )!;
    const beforeBase = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
      beforeTranslate,
    )!;
    expect(Number(afterTranslate[1])).toBeCloseTo(
      Number(beforeBase[1]) + 60 / beforeView.scale,
      6,
    );
    // The canvas pan must not have moved.
    expect(viewTransform(viewport)).toEqual(beforeView);
    kid.dispatch("pointerup", { pointerId: 7 });
    // The click that follows a drag is swallowed...
    kid.dispatch("click");
    expect(selected).toEqual([]);
    // ...but the next plain click selects.
    kid.dispatch("click");
    expect(selected).toEqual(["kid"]);
  });

  it("a re-render cancels a pending drag redraw", () => {
    const { container, session } = setupSession();
    session.render(STUB_DIAGRAM);
    const kid = groupFor(container, "Kid");
    // Start a node drag: the move schedules a redraw for the next frame...
    kid.dispatch("pointerdown", { pointerId: 7, clientX: 200, clientY: 300 });
    kid.dispatch("pointermove", { pointerId: 7, clientX: 260, clientY: 300 });
    expect(rafQueue).toHaveLength(1);
    // ...but re-rendering first drops it; the cold render redrew once itself.
    session.render(STUB_DIAGRAM);
    expect(rafQueue).toHaveLength(0);
    const freshKid = groupFor(container, "Kid");
    const freshTransform = freshKid.getAttribute("transform");
    // The frame boundary must not run the stale drag redraw...
    flushFrames();
    // ...so the card stays where the fresh render put it: one redraw, no more.
    expect(freshKid.getAttribute("transform")).toBe(freshTransform);
  });

  it("a plain click selects the node", () => {
    const { container, session, selected } = setupSession();
    session.render(STUB_DIAGRAM);
    groupFor(container, "Spouse").dispatch("click");
    expect(selected).toEqual(["spouse"]);
  });

  it("double-click focuses (re-roots) the node", () => {
    const { container, session, focused } = setupSession();
    session.render(STUB_DIAGRAM);
    groupFor(container, "Kid").dispatch("dblclick");
    expect(focused).toEqual(["kid"]);
  });

  it("arrow keys rove focus and Enter selects the focused node", () => {
    const { container, session, selected } = setupSession();
    session.render(STUB_DIAGRAM);
    const svg = svgOf(container);
    groupFor(container, "Root").focus();
    // Focus moved into the tree: the root is the single tabbable node.
    expect(stubDocument.activeElement?.getAttribute("aria-label")).toContain(
      "Root Person",
    );
    svg.dispatch("keydown", { key: "ArrowRight" });
    const next = stubDocument.activeElement;
    expect(next?.getAttribute("aria-label")).toContain("Spouse Person");
    // Roving tabindex stays on exactly one node.
    const tabbable = nodeGroups(container).filter(
      (g) => g.getAttribute("tabindex") === "0",
    );
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toBe(next);
    // Enter selects the focused person.
    svg.dispatch("keydown", { key: "Enter" });
    expect(selected).toEqual(["spouse"]);
  });

  it("destroy clears the view and the session renders again from cold", () => {
    const { container, session } = setupSession();
    session.render(STUB_DIAGRAM);
    const first = viewTransform(viewportOf(container));
    session.destroy();
    expect(container.children).toHaveLength(0);
    // Zoom/fit after destroy are no-ops, not crashes.
    session.zoomIn();
    session.fit();
    session.render(STUB_DIAGRAM);
    expect(nodeGroups(container)).toHaveLength(3);
    // A re-render starts from a fresh cold-open fit, not stale state.
    expect(viewTransform(viewportOf(container))).toEqual(first);
  });
});
