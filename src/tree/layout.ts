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
 * One row per generation, no overlaps, every partner of a person placed
 * adjacent to them (hub in the middle, partners either side in spouse-edge
 * order). Each unit is centered over the midpoints of the couples and single
 * parents its children belong to, so children sit under the right parent or
 * couple. Deepest generation first, input order within a row: deterministic
 * for the same input.
 */
export function layout(
  nodes: KinshipNode[],
  edges: KinshipEdge[],
): PositionedNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parentsOf = new Map<string, string[]>();
  const partnersOf = new Map<string, string[]>();
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    if (e.kind === "parent") {
      // Edges point child → parent.
      const list = parentsOf.get(e.from) ?? [];
      list.push(e.to);
      parentsOf.set(e.from, list);
    } else {
      const a = partnersOf.get(e.from) ?? [];
      a.push(e.to);
      partnersOf.set(e.from, a);
      const b = partnersOf.get(e.to) ?? [];
      b.push(e.from);
      partnersOf.set(e.to, b);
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
    // Group same-generation spouse edges into units: a hub (most partners,
    // row-order tiebreak) sits in the middle with its partners either side
    // in spouse-edge order; other members chain outward in component order.
    const used = new Set<string>();
    const units: KinshipNode[][] = [];
    const row = rows.get(gen)!;
    for (const n of row) {
      if (used.has(n.id)) continue;
      const partners = (partnersOf.get(n.id) ?? []).filter(
        (id) => byId.get(id)?.generation === gen && !used.has(id),
      );
      let bestId = n.id;
      for (const id of partners) {
        if ((partnersOf.get(id) ?? []).length > (partnersOf.get(bestId) ?? []).length) {
          bestId = id;
        }
      }
      const hub = byId.get(bestId)!;
      const hubPartners = (partnersOf.get(hub.id) ?? []).filter(
        (id) => id !== hub.id && byId.get(id)?.generation === gen,
      );
      const unit: KinshipNode[] = [];
      const mid = Math.floor(hubPartners.length / 2);
      const left = hubPartners.slice(0, mid);
      const right = hubPartners.slice(mid);
      unit.push(...left.map((id) => byId.get(id)!), hub);
      unit.push(...right.map((id) => byId.get(id)!));
      for (const member of unit) used.add(member.id);
      units.push(unit);
    }

    // The first unit has no left bound (it may sit at negative x when
    // centered over its children); later units are clamped so they never
    // overlap the previous one.
    let cursor: number | null = null;
    for (const unit of units) {
      const width = unit.length * NODE_W + (unit.length - 1) * GAP_X;
      // Member center offsets within the unit, relative to its left edge
      // (members are not placed yet when constraints are computed).
      const unitX = (id: string) =>
        unit.findIndex((n) => n.id === id) * COL_W + NODE_W / 2;
      // Each placed child of a unit member pulls the unit toward the
      // midpoint of its present parents (or straight over a single parent).
      const centers: number[] = [];
      for (const member of unit) {
        for (const [childId, parentIds] of parentsOf) {
          if (!parentIds.includes(member.id)) continue;
          const cx = xs.get(childId);
          if (cx === undefined) continue;
          const childCenter = cx + NODE_W / 2;
          const present = parentIds.filter((p) =>
            unit.some((n) => n.id === p),
          );
          const mid =
            present.length > 0
              ? present.reduce((a, p) => a + unitX(p), 0) / present.length
              : childCenter;
          centers.push(childCenter - mid);
        }
      }
      // Constraints are on the unit's left edge; convert to a desired center.
      const desired =
        centers.length > 0
          ? centers.reduce((a, b) => a + b, 0) / centers.length + width / 2
          : null;
      const x: number =
        desired === null
          ? (cursor ?? 0)
          : Math.max(desired - width / 2, cursor ?? Number.NEGATIVE_INFINITY);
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