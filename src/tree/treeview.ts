import type { GedcomData } from "../gedcom";
import type { KinshipDiagram, KinshipRole } from "./kinship";
import {
  EDGE_CORNER_R,
  GAP_X,
  NODE_H,
  NODE_W,
  familyBusPlan,
  layout,
  pyramidFamilyLayout,
  roundedPath,
  spouseLinkRoute,
  type PositionedNode,
} from "./layout";

export interface Transform {
  x: number;
  y: number;
  scale: number;
}

export const MIN_SCALE = 0.2;
export const MAX_SCALE = 4;

/** Zoom at pixel point (px, py): the world point under the cursor stays fixed. */
export function zoomAtPoint(
  t: Transform,
  factor: number,
  px: number,
  py: number,
): Transform {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, t.scale * factor));
  const wx = (px - t.x) / t.scale;
  const wy = (py - t.y) / t.scale;
  return { scale, x: px - wx * scale, y: py - wy * scale };
}

/**
 * Wheel zoom factor for one scroll event: smooth exponential step so
 * small trackpad deltas give fine control, clamped per event.
 */
export function wheelZoomFactor(deltaY: number): number {
  return Math.min(1.25, Math.max(0.8, Math.exp(-deltaY * 0.002)));
}

/** Drag offset: pure translation. */
export function panBy(t: Transform, dx: number, dy: number): Transform {
  return { x: t.x + dx, y: t.y + dy, scale: t.scale };
}

/**
 * Two-finger pinch: scale by newDist/oldDist about the pointer midpoint.
 * oldDist <= 0 (degenerate touch) leaves the transform unchanged.
 */
export function pinchZoom(
  t: Transform,
  newDist: number,
  oldDist: number,
  midX: number,
  midY: number,
): Transform {
  if (oldDist <= 0 || newDist <= 0) return t;
  return zoomAtPoint(t, newDist / oldDist, midX, midY);
}

/** Per-person drag offset in world units. */
export interface DragOffset {
  dx: number;
  dy: number;
}

/**
 * Layout positions plus per-person drag offsets, for nodes and edges alike.
 * Pure; the offsets are session-only state (a reload recomputes the tidy
 * layout), so nothing here persists them.
 */
export function applyOffsets(
  positioned: PositionedNode[],
  offsets: ReadonlyMap<string, DragOffset>,
): PositionedNode[] {
  return positioned.map((p) => {
    const off = offsets.get(p.node.id);
    return off ? { ...p, x: p.x + off.dx, y: p.y + off.dy } : p;
  });
}

export type RovingDirection =
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown";

/** Pure key-to-action mapping for the tree view; null means "not handled". */
export type TreeKeyAction =
  | { type: "roving"; direction: RovingDirection }
  | { type: "zoom-in" }
  | { type: "zoom-out" }
  | { type: "fit" }
  | { type: "select" };

/** Arrow keys move focus between nodes (roving tabindex); the rest are view actions. */
export function treeKeyAction(key: string): TreeKeyAction | null {
  switch (key) {
    case "ArrowLeft":
    case "ArrowRight":
    case "ArrowUp":
    case "ArrowDown":
      return { type: "roving", direction: key };
    case "+":
    case "=":
      return { type: "zoom-in" };
    case "-":
    case "_":
      return { type: "zoom-out" };
    case "0":
      return { type: "fit" };
    case "Enter":
    case " ":
      return { type: "select" };
    default:
      return null;
  }
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Minimum pan that keeps a world-space rect fully inside the view.
 * Returns the transform unchanged when the rect is already visible.
 */
export function panToFitRect(
  t: Transform,
  rect: Rect,
  viewWidth: number,
  viewHeight: number,
): Transform {
  const left = t.x + rect.x * t.scale;
  const top = t.y + rect.y * t.scale;
  const right = left + rect.width * t.scale;
  const bottom = top + rect.height * t.scale;
  let dx = 0;
  let dy = 0;
  if (right > viewWidth) dx = viewWidth - right;
  else if (left < 0) dx = -left;
  if (bottom > viewHeight) dy = viewHeight - bottom;
  else if (top < 0) dy = -top;
  return dx === 0 && dy === 0 ? t : { ...t, x: t.x + dx, y: t.y + dy };
}

/** Minimal node record for roving-focus math: id, generation, and position. */
export interface RovingNode {
  id: string;
  generation: number;
  x: number;
  y: number;
}

/**
 * Target id for an arrow key under the roving tabindex model, or null when
 * there is no node in that direction. Left/Right move to the previous/next
 * node in the same generation row; Up/Down move to the horizontally nearest
 * node in the nearest generation row above/below. Ties break by row order.
 */
export function rovingTarget(
  nodes: RovingNode[],
  currentId: string,
  direction: RovingDirection,
): string | null {
  const current = nodes.find((n) => n.id === currentId);
  if (!current) return null;
  const currentCenter = current.x + NODE_W / 2;
  if (direction === "ArrowLeft" || direction === "ArrowRight") {
    // Row order: sorted by x, ties broken by input order.
    const row = nodes
      .map((n, index) => ({ n, index }))
      .filter((e) => e.n.generation === current.generation)
      .sort((a, b) => a.n.x - b.n.x || a.index - b.index);
    const idx = row.findIndex((e) => e.n.id === currentId);
    const target = direction === "ArrowRight" ? row[idx + 1] : row[idx - 1];
    return target ? target.n.id : null;
  }
  // Up/Down: nearest row strictly above (smaller y) or below (larger y).
  const above = direction === "ArrowUp";
  const pool = nodes.filter((n) => (above ? n.y < current.y : n.y > current.y));
  if (pool.length === 0) return null;
  const edgeY = above
    ? Math.max(...pool.map((n) => n.y))
    : Math.min(...pool.map((n) => n.y));
  const edgeRow = pool.filter((n) => n.y === edgeY);
  let best = edgeRow[0];
  let bestDist = Math.abs(best.x + NODE_W / 2 - currentCenter);
  for (const n of edgeRow) {
    const dist = Math.abs(n.x + NODE_W / 2 - currentCenter);
    // Strict < keeps the first node in row order on ties.
    if (dist < bestDist) {
      best = n;
      bestDist = dist;
    }
  }
  return best.id;
}

let instructionsSeq = 0;

/** Unique id per renderTree call, so multiple trees don't collide. */
export function nextInstructionsId(): string {
  return `tree-keyboard-instructions-${++instructionsSeq}`;
}

const SVG_NS = "http://www.w3.org/2000/svg";

// Node card fills/strokes per role: the root keeps its green tint; every
// other role shares one neutral card. Light tints keep the dark text at
// WCAG AA.
const ROLE_STYLE: Record<KinshipRole, { fill: string; stroke: string }> = {
  root: { fill: "#dcebdd", stroke: "#4a7c59" },
  ancestor: { fill: "#f7f5f0", stroke: "#e2dccf" },
  sibling: { fill: "#f7f5f0", stroke: "#e2dccf" },
  relative: { fill: "#f7f5f0", stroke: "#e2dccf" },
  spouse: { fill: "#f7f5f0", stroke: "#e2dccf" },
  descendant: { fill: "#f7f5f0", stroke: "#e2dccf" },
};

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, value);
  }
  return node;
}

/** "1890–1955", "b. 1890", "d. 1955", or "" — shows only what exists. */
export function yearsLine(birthDate: string, deathDate: string): string {
  const birth = /\d{4}/.exec(birthDate)?.[0];
  const death = /\d{4}/.exec(deathDate)?.[0];
  if (birth && death) return `${birth}–${death}`;
  if (birth) return `b. ${birth}`;
  if (death) return `d. ${death}`;
  return "";
}

/** Tree view modes: the whole-family diagram or the ancestor pyramid. */
export type TreeMode = "diagram" | "pyramid";

/**
 * SVG diagram with drag-pan, wheel-zoom (toward the cursor) and two-finger
 * pinch-zoom (about the pinch midpoint).
 * Click a node → onSelect(id); double-click → onFocus(id).
 * Opens centred on the root node at scale 1, so large diagrams stay readable;
 * the "0" key still fits everything.
 * In "pyramid" mode the family-scope diagram is drawn as two blocks:
 * ahnentafel ancestor rows above, and the root plus every non-ancestor below
 * them; `data` is required there for FAMC parent order.
 */
export function renderTree(
  container: HTMLElement,
  diagram: KinshipDiagram,
  onSelect: (id: string) => void,
  onFocus: (id: string) => void,
  data?: GedcomData,
  mode: TreeMode = "diagram",
): void {
  container.textContent = "";
  const positioned =
    mode === "pyramid" && data
      ? pyramidFamilyLayout(data, diagram.nodes, diagram.edges)
      : layout(diagram.nodes, diagram.edges);
  // People with a partner in the diagram get a mauve inset outline, so
  // spouse status stays visible without changing role fills.
  const partnerIds = new Set(
    diagram.edges
      .filter((e) => e.kind === "spouse")
      .flatMap((e) => [e.from, e.to]),
  );

  // No role="application": nodes are plain buttons; the container only
  // labels and describes the diagram.
  const svg = el("svg", {
    width: "100%",
    height: "100%",
    "aria-label": "Family tree diagram",
  });
  svg.style.display = "block";
  svg.style.cursor = "grab";
  const viewport = el("g", {});
  svg.append(viewport);

  const instructionsId = nextInstructionsId();
  const instructions = document.createElement("div");
  instructions.id = instructionsId;
  instructions.textContent =
    "Family tree diagram. Press Tab to move into the tree, then arrow keys " +
    "to move focus between people. Enter or Space selects a person. " +
    "Plus and minus zoom, zero fits the view.";
  Object.assign(instructions.style, {
    position: "absolute",
    width: "1px",
    height: "1px",
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  });
  svg.setAttribute("aria-describedby", instructionsId);
  container.append(instructions, svg);

  // Fit bounds come from the node rects.
  const fitRects = positioned.map((p) => ({
    x: p.x,
    y: p.y,
    width: NODE_W,
    height: NODE_H,
  }));
  // Readable start view: centre the root node in the container at scale 1
  // instead of shrinking the whole diagram to fit. The "0" key still fits.
  const rootNode = positioned.find((p) => p.node.role === "root");
  let transform: Transform = rootNode
    ? {
        scale: 1,
        x:
          (svg.clientWidth || 800) / 2 - (rootNode.x + NODE_W / 2),
        y:
          (svg.clientHeight || 600) / 2 - (rootNode.y + NODE_H / 2),
      }
    : { x: 0, y: 0, scale: 1 };

  function applyTransform(): void {
    viewport.setAttribute(
      "transform",
      `translate(${transform.x} ${transform.y}) scale(${transform.scale})`,
    );
  }
  applyTransform();

  // Edges draw below the node cards; both layers are filled by redraw().
  const edgeLayer = el("g", {});
  const nodeLayer = el("g", {});
  viewport.append(edgeLayer, nodeLayer);

  // Per-person drag offsets in world units. Session-only: a reload
  // recomputes the tidy layout, so the offsets are never persisted.
  const offsets = new Map<string, DragOffset>();
  let rafId = 0;

  // Rebuild edges from offset positions and move the node cards to match,
  // so every edge touching a dragged node follows it live.
  function redraw(): void {
    const pos = applyOffsets(positioned, offsets);
    const posById = new Map(pos.map((p) => [p.node.id, p]));
    edgeLayer.textContent = "";
    // Parent-child lines, routed through family bus lines (one stub +
    // horizontal bus + drops per family) so parallel children never
    // produce crossing diagonals.
    const EDGE_STROKE = "#c8bfae";
    const EDGE_WIDTH = "1.5";
    const busPlan = familyBusPlan(pos, diagram.edges);
    for (const d of busPlan.direct) {
      edgeLayer.append(
        el("line", {
          x1: String(d.x),
          y1: String(d.fromY),
          x2: String(d.x),
          y2: String(d.toY),
          fill: "none",
          stroke: EDGE_STROKE,
          "stroke-width": EDGE_WIDTH,
        }),
      );
    }
    const BUS_CAP_LEN = 8;
    const edgePath = (d: string) =>
      el("path", {
        d,
        fill: "none",
        stroke: EDGE_STROKE,
        "stroke-width": EDGE_WIDTH,
      });
    for (const bus of busPlan.buses) {
      // One group per bus, tagged with the row-gap bounds the routing
      // respected (stub bottom, min child top), so tests can check bounds.
      const busGroup = el("g", {
        "data-bus-stub-y": String(bus.stubY),
        "data-bus-child-top": String(
          Math.min(...bus.drops.map((d) => d.toY)),
        ),
      });
      edgeLayer.append(busGroup);
      const line = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        extra: Record<string, string> = {},
      ) =>
        el("line", {
          x1: String(x1),
          y1: String(y1),
          x2: String(x2),
          y2: String(y2),
          fill: "none",
          stroke: EDGE_STROKE,
          "stroke-width": EDGE_WIDTH,
          ...extra,
        });
      const add = (node: SVGElement) => busGroup.append(node);
      // Rounded elbows: where the stub meets the bus at a bus end, or a
      // drop leaves the bus, the 90° bend becomes a small quadratic
      // curve. The stub and drop lines stop short of the bend; the bus
      // horizontal stays full-length underneath.
      const stubAtEnd =
        (bus.stubX === bus.busMinX || bus.stubX === bus.busMaxX) &&
        bus.busMinX !== bus.busMaxX;
      const stubEndY = stubAtEnd ? bus.busY - EDGE_CORNER_R : bus.busY;
      add(line(bus.stubX, bus.stubY, bus.stubX, stubEndY));
      add(line(bus.busMinX, bus.busY, bus.busMaxX, bus.busY));
      if (stubAtEnd) {
        const dir = bus.stubX === bus.busMinX ? 1 : -1;
        add(
          edgePath(
            roundedPath(
              [
                { x: bus.stubX, y: stubEndY },
                { x: bus.stubX, y: bus.busY },
                { x: bus.stubX + dir * EDGE_CORNER_R, y: bus.busY },
              ],
              EDGE_CORNER_R,
            ),
          ),
        );
      }
      for (const drop of bus.drops) {
        if (drop.x === bus.stubX || bus.busMinX === bus.busMaxX) {
          // Straight through the bus: no elbow to round.
          add(line(drop.x, bus.busY, drop.x, drop.toY));
          continue;
        }
        // Curve approaches the drop from the stub's side of the bend.
        const fromX = drop.x + (bus.stubX > drop.x ? EDGE_CORNER_R : -EDGE_CORNER_R);
        add(
          edgePath(
            roundedPath(
              [
                { x: fromX, y: bus.busY },
                { x: drop.x, y: bus.busY },
                { x: drop.x, y: bus.busY + EDGE_CORNER_R },
              ],
              EDGE_CORNER_R,
            ),
          ),
        );
        add(line(drop.x, bus.busY + EDGE_CORNER_R, drop.x, drop.toY));
      }
      // End caps: short downward ticks at both bus ends, so buses sharing a
      // height read as separate brackets instead of one continuous line.
      add(
        line(bus.busMinX, bus.busY, bus.busMinX, bus.busY + BUS_CAP_LEN, {
          "data-bus-cap": "true",
        }),
      );
      add(
        line(bus.busMaxX, bus.busY, bus.busMaxX, bus.busY + BUS_CAP_LEN, {
          "data-bus-cap": "true",
        }),
      );
    }
    // Spouse links: distinct dashed style between the two nodes. When the
    // straight line would cut through a third person's box (after a drag),
    // the link routes as an elbow below the lower spouse instead.
    for (const edge of diagram.edges) {
      if (edge.kind !== "spouse") continue;
      const from = posById.get(edge.from);
      const to = posById.get(edge.to);
      if (!from || !to) continue;
      const left = from.x <= to.x ? from : to;
      const right = from.x <= to.x ? to : from;
      const route = spouseLinkRoute(left, right, pos);
      if (route.kind === "straight") {
        edgeLayer.append(
          el("line", {
            x1: String(route.from.x),
            y1: String(route.from.y),
            x2: String(route.to.x),
            y2: String(route.to.y),
            stroke: "#d4a9c6",
            "stroke-width": "2",
            "stroke-dasharray": "6 4",
          }),
        );
      } else {
        edgeLayer.append(
          el("path", {
            d: roundedPath(route.points, EDGE_CORNER_R),
            fill: "none",
            stroke: "#d4a9c6",
            "stroke-width": "2",
            "stroke-dasharray": "6 4",
            "data-spouse-elbow": "true",
          }),
        );
      }
    }
    for (const p of pos) {
      nodeEls.get(p.node.id)?.setAttribute(
        "transform",
        `translate(${p.x} ${p.y})`,
      );
    }
  }

  // One redraw per animation frame at most while dragging.
  function scheduleRedraw(): void {
    if (rafId !== 0) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      redraw();
    });
  }

  // Id of the node that currently has keyboard focus, for Enter/Space select.
  let focusedId: string | null = null;
  // Id of the single node in the tab order (roving tabindex).
  let rovingId: string | null = positioned[0]?.node.id ?? null;
  const rovingNodes = positioned.map((p) => ({
    id: p.node.id,
    generation: p.node.generation,
    x: p.x,
    y: p.y,
  }));
  const nodeEls = new Map<string, SVGElement>();

  function setRoving(id: string | null): void {
    rovingId = id;
    for (const [nodeId, nodeEl] of nodeEls) {
      nodeEl.setAttribute("tabindex", nodeId === id ? "0" : "-1");
    }
  }

  // Id of the selected node; aria-pressed reflects it on the node itself.
  function select(id: string): void {
    for (const [nodeId, nodeEl] of nodeEls) {
      nodeEl.setAttribute("aria-pressed", String(nodeId === id));
    }
    onSelect(id);
  }

  // A node drag ends with a click event; swallow that click so dragging
  // never re-selects the person.
  let suppressClick = false;

  svg.addEventListener("keydown", (e) => {
    const action = treeKeyAction(e.key);
    if (!action) return;
    e.preventDefault();
    switch (action.type) {
      case "roving": {
        if (focusedId === null) return;
        const target = rovingTarget(rovingNodes, focusedId, action.direction);
        // No node in that direction: do nothing.
        if (target === null) return;
        nodeEls.get(target)?.focus();
        break;
      }
      case "zoom-in":
      case "zoom-out": {
        const factor = action.type === "zoom-in" ? 1.1 : 1 / 1.1;
        const cx = (svg.clientWidth || 800) / 2;
        const cy = (svg.clientHeight || 600) / 2;
        transform = zoomAtPoint(transform, factor, cx, cy);
        break;
      }
      case "fit":
        transform = fitTransform(
          fitRects,
          svg.clientWidth || 800,
          svg.clientHeight || 600,
        );
        break;
      case "select":
        if (focusedId !== null) select(focusedId);
        break;
    }
    applyTransform();
  });

  let dragging = false;
  let dragged = false;
  let last: { x: number; y: number } | null = null;
  let moved = 0; // Accumulated pointer travel since pointerdown.

  // Active pointers keyed by pointerId; two entries means a pinch.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0; // Distance between the two pinch pointers.

  // touch-action: none keeps the browser from claiming the two-finger
  // gesture for page zoom, so pointermove fires for pinch-zoom.
  svg.style.touchAction = "none";

  /** Midpoint and distance of the two active pointers, in svg coordinates. */
  function pinchInfo(): { midX: number; midY: number; dist: number } | null {
    const pts = [...pointers.values()];
    if (pts.length < 2) return null;
    const rect = svg.getBoundingClientRect();
    const a = pts[0];
    const b = pts[1];
    return {
      midX: (a.x + b.x) / 2 - rect.left,
      midY: (a.y + b.y) / 2 - rect.top,
      dist: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }

  svg.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    svg.setPointerCapture(e.pointerId);
    svg.style.cursor = "grabbing";
    if (pointers.size === 1) {
      dragging = true;
      dragged = false;
      moved = 0;
      last = { x: e.clientX, y: e.clientY };
    } else {
      // Second finger down: suppress single-pointer panning for the pinch.
      dragging = false;
      last = null;
      pinchDist = pinchInfo()?.dist ?? 0;
    }
  });
  svg.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    const pinch = pinchInfo();
    if (pinch && pinchDist > 0) {
      transform = pinchZoom(
        transform,
        pinch.dist,
        pinchDist,
        pinch.midX,
        pinch.midY,
      );
      pinchDist = pinch.dist;
      applyTransform();
      return;
    }
    if (!dragging || !last) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 3) dragged = true;
    transform = panBy(transform, dx, dy);
    last = { x: e.clientX, y: e.clientY };
    applyTransform();
  });
  svg.addEventListener("pointerup", (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      dragging = false;
      last = null;
      svg.style.cursor = "grab";
    }
    pinchDist = 0;
    // Capture may already be lost (e.g. browser took over); don't throw.
    try {
      svg.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  });
  svg.addEventListener("pointercancel", (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      dragging = false;
      last = null;
      svg.style.cursor = "grab";
    }
    pinchDist = 0;
  });
  svg.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const factor = wheelZoomFactor(e.deltaY);
      transform = zoomAtPoint(
        transform,
        factor,
        e.clientX - rect.left,
        e.clientY - rect.top,
      );
      applyTransform();
    },
    { passive: false },
  );

  // Layout order (input order within rows) gives the deterministic tab order.
  for (const p of positioned) {
    const roleStyle = ROLE_STYLE[p.node.role];
    const baseStroke = roleStyle.stroke;
    const draggable = mode === "diagram";
    const g = el("g", {
      transform: `translate(${p.x} ${p.y})`,
      cursor: draggable ? "grab" : "pointer",
      tabindex: "-1",
      role: "button",
      "aria-pressed": "false",
    });
    const years = yearsLine(p.node.person.birthDate, p.node.person.deathDate);
    g.setAttribute(
      "aria-label",
      `${p.node.person.name || p.node.id}` +
        (years ? `, ${years}` : "") +
        `, ${p.node.role}`,
    );
    const rect = el("rect", {
      width: String(NODE_W),
      height: String(NODE_H),
      rx: "12",
      fill: roleStyle.fill,
      stroke: baseStroke,
      "stroke-width": "1.5",
    });
    g.append(rect);
    if (partnerIds.has(p.node.id)) {
      // Inset outline on top of the role rect; the focus ring restyles the
      // main rect, so the two never clash.
      g.append(
        el("rect", {
          x: "3",
          y: "3",
          width: String(NODE_W - 6),
          height: String(NODE_H - 6),
          rx: "12",
          fill: "none",
          stroke: "#c9a2bd",
          "stroke-width": "2",
          "data-partner-outline": "true",
        }),
      );
    }
    // High-contrast focus ring via SVG stroke (CSS outline is unreliable on
    // SVG elements across browsers).
    nodeEls.set(p.node.id, g);
    g.addEventListener("focus", () => {
      focusedId = p.node.id;
      rect.setAttribute("stroke", "#155ee0");
      rect.setAttribute("stroke-width", "3");
      setRoving(p.node.id);
      // Pan-to-focus: keep the focused node fully visible.
      transform = panToFitRect(
        transform,
        { x: p.x, y: p.y, width: NODE_W, height: NODE_H },
        svg.clientWidth || 800,
        svg.clientHeight || 600,
      );
      applyTransform();
    });
    g.addEventListener("blur", () => {
      if (focusedId === p.node.id) focusedId = null;
      rect.setAttribute("stroke", baseStroke);
      rect.setAttribute("stroke-width", "1.5");
    });
    const name = el(
      "text",
      {
        x: String(NODE_W / 2),
        y: "32",
        "text-anchor": "middle",
        "font-size": "14",
        "font-weight": "600",
      },
    );
    name.textContent = p.node.person.name || p.node.id;
    g.append(name);
    if (years) {
      // Muted, one step below the name: the hierarchy stays name > dates.
      const yearsEl = el(
        "text",
        {
          x: String(NODE_W / 2),
          y: "56",
          "text-anchor": "middle",
          "font-size": "12",
          fill: "#5d564d",
        },
      );
      yearsEl.textContent = years;
      g.append(yearsEl);
    }
    if (draggable) {
      // Dragging a node moves it; the canvas pan handler on the svg must
      // not see the pointerdown, hence stopPropagation. Pointer capture
      // keeps the drag alive outside the card, and pointer events cover
      // touch (the container's touch-action: none prevents scroll hijack).
      let nodeDrag: {
        pointerId: number;
        lastX: number;
        lastY: number;
        moved: boolean;
      } | null = null;
      g.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        nodeDrag = {
          pointerId: e.pointerId,
          lastX: e.clientX,
          lastY: e.clientY,
          moved: false,
        };
        g.setPointerCapture(e.pointerId);
        g.style.cursor = "grabbing";
      });
      g.addEventListener("pointermove", (e) => {
        if (!nodeDrag || e.pointerId !== nodeDrag.pointerId) return;
        // Screen delta to world units: the viewport scale applies.
        const dx = (e.clientX - nodeDrag.lastX) / transform.scale;
        const dy = (e.clientY - nodeDrag.lastY) / transform.scale;
        if (dx === 0 && dy === 0) return;
        nodeDrag.lastX = e.clientX;
        nodeDrag.lastY = e.clientY;
        nodeDrag.moved = true;
        const off = offsets.get(p.node.id) ?? { dx: 0, dy: 0 };
        offsets.set(p.node.id, { dx: off.dx + dx, dy: off.dy + dy });
        scheduleRedraw();
      });
      const endNodeDrag = (e: PointerEvent) => {
        if (!nodeDrag || e.pointerId !== nodeDrag.pointerId) return;
        if (nodeDrag.moved) suppressClick = true;
        nodeDrag = null;
        g.style.cursor = "grab";
        // Capture may already be lost (e.g. browser took over); don't throw.
        try {
          g.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      };
      g.addEventListener("pointerup", endNodeDrag);
      g.addEventListener("pointercancel", endNodeDrag);
    }
    g.addEventListener("click", (e) => {
      e.stopPropagation();
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      if (!dragged) select(p.node.id);
    });
    g.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      onFocus(p.node.id);
    });
    nodeLayer.append(g);
  }
  redraw();
  // Exactly one node starts in the tab order.
  setRoving(rovingId);
}

/**
 * Center the given world rects in the container at a scale that fits (max 1).
 */
export function fitTransform(
  rects: Rect[],
  width: number,
  height: number,
): Transform {
  if (rects.length === 0) return { x: 0, y: 0, scale: 1 };
  // reduce, not spread: Math.min(...array) throws RangeError on huge arrays.
  const minX = rects.reduce((m, r) => Math.min(m, r.x), Infinity);
  const maxX = rects.reduce((m, r) => Math.max(m, r.x + r.width), -Infinity);
  const minY = rects.reduce((m, r) => Math.min(m, r.y), Infinity);
  const maxY = rects.reduce((m, r) => Math.max(m, r.y + r.height), -Infinity);
  const diagramW = maxX - minX;
  const diagramH = maxY - minY;
  const scale = Math.min(
    MAX_SCALE,
    Math.max(
      MIN_SCALE,
      Math.min(1, (width - 2 * GAP_X) / diagramW, (height - 2 * GAP_X) / diagramH),
    ),
  );
  return {
    scale,
    x: (width - diagramW * scale) / 2 - minX * scale,
    y: (height - diagramH * scale) / 2 - minY * scale,
  };
}