import type { KinshipDiagram } from "./kinship";
import { GAP_X, NODE_H, NODE_W, layout, type PositionedNode } from "./layout";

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

/** Drag offset: pure translation. */
export function panBy(t: Transform, dx: number, dy: number): Transform {
  return { x: t.x + dx, y: t.y + dy, scale: t.scale };
}

export interface TreeKeyModifiers {
  shift?: boolean;
}

/** Pure key-to-action mapping for the tree view; null means "not handled". */
export type TreeKeyAction =
  | { type: "pan"; dx: number; dy: number }
  | { type: "zoom-in" }
  | { type: "zoom-out" }
  | { type: "fit" }
  | { type: "select" };

/** One node-width per press; shift multiplies the step. */
export function treeKeyAction(
  key: string,
  modifiers: TreeKeyModifiers = {},
): TreeKeyAction | null {
  const step = NODE_W * (modifiers.shift ? 4 : 1);
  switch (key) {
    case "ArrowLeft":
      return { type: "pan", dx: step, dy: 0 };
    case "ArrowRight":
      return { type: "pan", dx: -step, dy: 0 };
    case "ArrowUp":
      return { type: "pan", dx: 0, dy: step };
    case "ArrowDown":
      return { type: "pan", dx: 0, dy: -step };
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

const SVG_NS = "http://www.w3.org/2000/svg";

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

/**
 * SVG diagram with drag-pan and wheel-zoom (toward the cursor).
 * Click a node → onSelect(id); double-click → onFocus(id).
 */
export function renderTree(
  container: HTMLElement,
  diagram: KinshipDiagram,
  onSelect: (id: string) => void,
  onFocus: (id: string) => void,
): void {
  container.textContent = "";
  const positioned = layout(diagram.nodes, diagram.edges);
  const byId = new Map(positioned.map((p) => [p.node.id, p]));

  const svg = el("svg", {
    width: "100%",
    height: "100%",
    role: "application",
    "aria-label": "Family tree diagram",
    tabindex: "0",
  });
  svg.style.display = "block";
  svg.style.cursor = "grab";
  const viewport = el("g", {});
  svg.append(viewport);

  const instructionsId = "tree-keyboard-instructions";
  const instructions = document.createElement("div");
  instructions.id = instructionsId;
  instructions.textContent =
    "Family tree diagram. Use Tab to move between people and Enter or " +
    "Space to select one. Arrow keys pan the view. Plus and minus zoom, " +
    "zero fits the view.";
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

  let transform: Transform = fitTransform(positioned, svg);

  function applyTransform(): void {
    viewport.setAttribute(
      "transform",
      `translate(${transform.x} ${transform.y}) scale(${transform.scale})`,
    );
  }
  applyTransform();

  // Parent-child lines first, so nodes draw on top.
  for (const edge of diagram.edges) {
    if (edge.kind !== "parent") continue;
    const parent = byId.get(edge.to);
    const child = byId.get(edge.from);
    if (!parent || !child) continue;
    viewport.append(
      el("line", {
        x1: String(parent.x + NODE_W / 2),
        y1: String(parent.y + NODE_H),
        x2: String(child.x + NODE_W / 2),
        y2: String(child.y),
        stroke: "#888",
        "stroke-width": "1.5",
      }),
    );
  }
  // Spouse links: distinct dashed style between the two nodes.
  for (const edge of diagram.edges) {
    if (edge.kind !== "spouse") continue;
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) continue;
    const left = from.x <= to.x ? from : to;
    const right = from.x <= to.x ? to : from;
    viewport.append(
      el("line", {
        x1: String(left.x + NODE_W),
        y1: String(left.y + NODE_H / 2),
        x2: String(right.x),
        y2: String(right.y + NODE_H / 2),
        stroke: "#c2559d",
        "stroke-width": "2",
        "stroke-dasharray": "6 4",
      }),
    );
  }

  // Id of the node that currently has keyboard focus, for Enter/Space select.
  let focusedId: string | null = null;

  svg.addEventListener("keydown", (e) => {
    const action = treeKeyAction(e.key, { shift: e.shiftKey });
    if (!action) return;
    e.preventDefault();
    switch (action.type) {
      case "pan":
        transform = panBy(transform, action.dx, action.dy);
        break;
      case "zoom-in":
      case "zoom-out": {
        const factor = action.type === "zoom-in" ? 1.1 : 1 / 1.1;
        const cx = (svg.clientWidth || 800) / 2;
        const cy = (svg.clientHeight || 600) / 2;
        transform = zoomAtPoint(transform, factor, cx, cy);
        break;
      }
      case "fit":
        transform = fitTransform(positioned, svg);
        break;
      case "select":
        if (focusedId !== null) onSelect(focusedId);
        break;
    }
    applyTransform();
  });

  let dragging = false;
  let dragged = false;
  let last: { x: number; y: number } | null = null;
  let moved = 0; // Accumulated pointer travel since pointerdown.

  svg.addEventListener("pointerdown", (e) => {
    dragging = true;
    dragged = false;
    moved = 0;
    last = { x: e.clientX, y: e.clientY };
    svg.setPointerCapture(e.pointerId);
    svg.style.cursor = "grabbing";
  });
  svg.addEventListener("pointermove", (e) => {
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
    dragging = false;
    last = null;
    svg.style.cursor = "grab";
    // Capture may already be lost (e.g. browser took over); don't throw.
    try {
      svg.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  });
  svg.addEventListener("pointercancel", () => {
    dragging = false;
    last = null;
    svg.style.cursor = "grab";
  });
  svg.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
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
    const baseStroke = p.node.role === "root" ? "#d99a2b" : "#999";
    const g = el("g", {
      transform: `translate(${p.x} ${p.y})`,
      cursor: "pointer",
      tabindex: "0",
      role: "button",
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
      rx: "10",
      fill: p.node.role === "root" ? "#fff3d6" : "#ffffff",
      stroke: baseStroke,
      "stroke-width": "1.5",
    });
    g.append(rect);
    // High-contrast focus ring via SVG stroke (CSS outline is unreliable on
    // SVG elements across browsers).
    g.addEventListener("focus", () => {
      focusedId = p.node.id;
      rect.setAttribute("stroke", "#155ee0");
      rect.setAttribute("stroke-width", "3");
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
        y: "24",
        "text-anchor": "middle",
        "font-size": "13",
      },
    );
    name.textContent = p.node.person.name || p.node.id;
    g.append(name);
    if (years) {
      const yearsEl = el(
        "text",
        {
          x: String(NODE_W / 2),
          y: "44",
          "text-anchor": "middle",
          "font-size": "11",
          fill: "#666",
        },
      );
      yearsEl.textContent = years;
      g.append(yearsEl);
    }
    g.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!dragged) onSelect(p.node.id);
    });
    g.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      onFocus(p.node.id);
    });
    viewport.append(g);
  }
}

/** Center the diagram in the container at a scale that fits (max 1). */
function fitTransform(
  positioned: PositionedNode[],
  svg: SVGElement,
): Transform {
  const width = svg.clientWidth || 800;
  const height = svg.clientHeight || 600;
  if (positioned.length === 0) return { x: 0, y: 0, scale: 1 };
  // reduce, not spread: Math.min(...array) throws RangeError on huge arrays.
  const minX = positioned.reduce((m, p) => Math.min(m, p.x), Infinity);
  const maxX = positioned.reduce((m, p) => Math.max(m, p.x + NODE_W), -Infinity);
  const minY = positioned.reduce((m, p) => Math.min(m, p.y), Infinity);
  const maxY = positioned.reduce((m, p) => Math.max(m, p.y + NODE_H), -Infinity);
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