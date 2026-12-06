import type { KinshipEdge, KinshipNode } from "./kinship";

export const NODE_W = 160;
export const NODE_H = 60;
export const GAP_X = 24;
export const GAP_Y = 80;
export const COL_W = NODE_W + GAP_X;
export const ROW_H = NODE_H + GAP_Y;

export interface PositionedNode {
  node: KinshipNode;
  /** Left edge in pixels. */
  x: number;
  /** Top edge in pixels; one row per generation. */
  y: number;
}

/**
 * Pure collision-resolution math: place a unit of `width` pixels so its
 * center sits at `desiredCenter` when known, never left of `cursor`.
 * Returns the unit's left edge.
 */
export function resolveX(
  desiredCenter: number | null,
  width: number,
  cursor: number,
): number {
  return desiredCenter === null
    ? cursor
    : Math.max(desiredCenter - width / 2, cursor);
}

/**
 * One row per generation, no overlaps, spouses adjacent, each unit centered
 * over its children (a shared ancestor with children from two families is
 * centered over all of them). Deepest generation first, input order within a
 * row: deterministic for the same input.
 */
export function layout(
  nodes: KinshipNode[],
  edges: KinshipEdge[],
): PositionedNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const childrenOf = new Map<string, string[]>();
  const spouseOf = new Map<string, string>();
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    if (e.kind === "parent") {
      // Edges point child → parent: the parent's children are the "from" ids.
      const list = childrenOf.get(e.to) ?? [];
      list.push(e.from);
      childrenOf.set(e.to, list);
    } else {
      spouseOf.set(e.from, e.to);
      spouseOf.set(e.to, e.from);
    }
  }

  const rows = new Map<number, KinshipNode[]>();
  for (const n of nodes) {
    const list = rows.get(n.generation) ?? [];
    list.push(n);
    rows.set(n.generation, list);
  }

  const xs = new Map<string, number>();
  // Deepest descendants first so every unit can center over placed children.
  const generations = [...rows.keys()].sort((a, b) => b - a);
  for (const gen of generations) {
    // Pair spouses into units (first-come-first-served by row order).
    // shortcut: spouses pair 1:1, so a person with two partners pairs with
    // one and the other spouse edge crosses; upgrade to a multi-partner
    // layout (spouse stacks) if multi-partner families matter.
    const used = new Set<string>();
    const units: KinshipNode[][] = [];
    for (const n of rows.get(gen)!) {
      if (used.has(n.id)) continue;
      const spouseId = spouseOf.get(n.id);
      const spouse =
        spouseId !== undefined && !used.has(spouseId)
          ? byId.get(spouseId)
          : undefined;
      if (spouse && spouse.generation === gen) {
        units.push([n, spouse]);
        used.add(n.id);
        used.add(spouse.id);
      } else {
        units.push([n]);
        used.add(n.id);
      }
    }

    let cursor = 0;
    for (const unit of units) {
      const width = unit.length * NODE_W + (unit.length - 1) * GAP_X;
      const childCenters: number[] = [];
      for (const n of unit) {
        for (const childId of childrenOf.get(n.id) ?? []) {
          const cx = xs.get(childId);
          if (cx !== undefined) childCenters.push(cx + NODE_W / 2);
        }
      }
      const desired =
        childCenters.length > 0
          ? childCenters.reduce((a, b) => a + b, 0) / childCenters.length
          : null;
      const x = resolveX(desired, width, cursor);
      unit.forEach((n, i) => xs.set(n.id, x + i * COL_W));
      cursor = x + width + GAP_X;
    }
  }

  return nodes.map((n) => ({
    node: n,
    x: xs.get(n.id) ?? 0,
    y: n.generation * ROW_H,
  }));
}