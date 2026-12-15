import type { GedcomData } from "../gedcom";
import type { KinshipEdge, KinshipNode } from "./kinship";

export const NODE_W = 200;
export const NODE_H = 76;
export const GAP_X = 24;
export const GAP_Y = 80;
export const COL_W = NODE_W + GAP_X;
export const ROW_H = NODE_H + GAP_Y;
/** Corner radius for rounded elbows on diagram connector lines. */
export const EDGE_CORNER_R = 8;

export interface Point {
  x: number;
  y: number;
}

/**
 * The radius roundedPath actually uses at a corner whose adjacent segment
 * lengths are inLen and outLen. Callers that draw the straight portion of a
 * rounded bend use this so the straight starts exactly where the curve ends.
 */
export function cornerRadius(
  inLen: number,
  outLen: number,
  radius: number,
): number {
  return Math.min(radius, inLen / 2, outLen / 2);
}

/**
 * SVG path through the points with endpoints unchanged and each interior
 * corner replaced by a quadratic curve of up to `radius`, clamped to half
 * of each adjacent segment so short segments never invert. Collinear or
 * degenerate points stay sharp (plain polyline, no curve).
 */
export function roundedPath(points: Point[], radius: number): string {
  if (points.length === 0) return "";
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    const inLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const outLen = Math.hypot(next.x - cur.x, next.y - cur.y);
    const cross = (cur.x - prev.x) * (next.y - cur.y) - (cur.y - prev.y) * (next.x - cur.x);
    if (inLen === 0 || outLen === 0 || Math.abs(cross) < 1e-9) {
      d += ` L ${cur.x} ${cur.y}`;
      continue;
    }
    const r = cornerRadius(inLen, outLen, radius);
    const inX = cur.x + ((prev.x - cur.x) / inLen) * r;
    const inY = cur.y + ((prev.y - cur.y) / inLen) * r;
    const outX = cur.x + ((next.x - cur.x) / outLen) * r;
    const outY = cur.y + ((next.y - cur.y) / outLen) * r;
    d += ` L ${inX} ${inY} Q ${cur.x} ${cur.y} ${outX} ${outY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export interface PositionedNode {
  node: KinshipNode;
  /** Left edge in pixels. */
  x: number;
  /** Top edge in pixels; one row per generation. */
  y: number;
}

interface Kinship {
  byId: Map<string, KinshipNode>;
  parentsOf: Map<string, string[]>;
  partnersOf: Map<string, string[]>;
}

function buildKinshipMaps(nodes: KinshipNode[], edges: KinshipEdge[]): Kinship {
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
  return { byId, parentsOf, partnersOf };
}

/**
 * Same-generation spouse components in row order: a hub (most partners,
 * row-order tiebreak) sits in the middle with its partners either side in
 * spouse-edge order; other members chain outward in component order.
 */
function buildUnits(
  row: KinshipNode[],
  kin: Kinship,
): KinshipNode[][] {
  const { byId, partnersOf } = kin;
  const used = new Set<string>();
  const units: KinshipNode[][] = [];
  for (const n of row) {
    if (used.has(n.id)) continue;
    const partners = (partnersOf.get(n.id) ?? []).filter(
      (id) => byId.get(id)?.generation === n.generation && !used.has(id),
    );
    let bestId = n.id;
    for (const id of partners) {
      if ((partnersOf.get(id) ?? []).length > (partnersOf.get(bestId) ?? []).length) {
        bestId = id;
      }
    }
    const hub = byId.get(bestId)!;
    const hubPartners = (partnersOf.get(hub.id) ?? []).filter(
      (id) =>
        id !== hub.id &&
        byId.get(id)?.generation === hub.generation &&
        !used.has(id),
    );
    const unit: KinshipNode[] = [];
    const mid = Math.floor(hubPartners.length / 2);
    unit.push(...hubPartners.slice(0, mid).map((id) => byId.get(id)!));
    unit.push(hub);
    unit.push(...hubPartners.slice(mid).map((id) => byId.get(id)!));
    for (const member of unit) used.add(member.id);
    units.push(unit);
  }
  return units;
}

/**
 * Children assigned to each unit: a child joins the unit containing the most
 * of its parents (ties go to the earlier unit), so every child shows up in
 * exactly one family group. Units without children stay childless.
 */
function assignChildren(
  units: KinshipNode[][],
  parentsOf: Map<string, string[]>,
  byId: Map<string, KinshipNode>,
): KinshipNode[][] {
  const result = units.map(() => [] as KinshipNode[]);
  const unitOf = new Map<string, number>();
  units.forEach((unit, i) => {
    for (const member of unit) unitOf.set(member.id, i);
  });
  for (const [childId, parentIds] of parentsOf) {
    const tally = new Map<number, number>();
    for (const pid of parentIds) {
      const i = unitOf.get(pid);
      if (i === undefined) continue;
      tally.set(i, (tally.get(i) ?? 0) + 1);
    }
    let best = -1;
    let bestCount = 0;
    // Tally insertion follows parent-edge order; strict > keeps the earlier
    // unit on ties.
    for (const [i, count] of tally) {
      if (count > bestCount) {
        bestCount = count;
        best = i;
      }
    }
    const child = byId.get(childId);
    if (child && best >= 0) result[best].push(child);
  }
  return result;
}

/**
 * One row per generation, no overlaps, every partner of a person placed
 * adjacent to them (hub in the middle, partners either side in spouse-edge
 * order). Two-pass placement per generation: pass 1 puts each unit under the
 * midpoint of its hub's placed parents (else packs left-to-right), pass 2
 * resolves same-row overlaps; finally, spouse couples re-center over the
 * average of their children's positions and overlaps resolve once more.
 * Deterministic for the same input.
 */
export function layout(
  nodes: KinshipNode[],
  edges: KinshipEdge[],
): PositionedNode[] {
  const kin = buildKinshipMaps(nodes, edges);
  const { byId, parentsOf } = kin;

  const rows = new Map<number, KinshipNode[]>();
  for (const n of nodes) {
    const list = rows.get(n.generation) ?? [];
    list.push(n);
    rows.set(n.generation, list);
  }

  const xs = new Map<string, number>();
  const unitsByGen = new Map<number, KinshipNode[][]>();
  // Ancestors first so pass 1 can place children under placed parents.
  const generations = [...rows.keys()].sort((a, b) => a - b);
  for (const gen of generations) {
    const units = buildUnits(rows.get(gen)!, kin);
    unitsByGen.set(gen, units);
    // Pass 1: place each unit, anchored member under its placed parents'
    // midpoint (both parents → midpoint, one → under that parent); units
    // with no placed parents pack left-to-right at the cursor.
    let cursor = 0;
    for (const unit of units) {
      const width = unit.length * NODE_W + (unit.length - 1) * GAP_X;
      // shortcut: only the first member with placed parents anchors a unit;
      // upgrade to per-member constraint solving if partners' parents ever
      // need competing anchors.
      const anchorIndex = unit.findIndex((n) =>
        (parentsOf.get(n.id) ?? []).some((p) => xs.has(p)),
      );
      let desired: number;
      if (anchorIndex >= 0) {
        const centers = (parentsOf.get(unit[anchorIndex].id) ?? [])
          .map((p) => xs.get(p))
          .filter((x): x is number => x !== undefined)
          .map((x) => x + NODE_W / 2);
        desired =
          centers.reduce((a, b) => a + b, 0) / centers.length -
          NODE_W / 2 -
          anchorIndex * COL_W;
      } else {
        desired = cursor;
      }
      const x = Math.round(desired);
      unit.forEach((n, i) => xs.set(n.id, x + i * COL_W));
      cursor = x + width + GAP_X;
    }
    // Pass 2: resolve same-row overlaps left-to-right (units shift as rigid
    // blocks so spouse adjacency survives).
    resolveOverlaps(units, xs);
  }

  // Re-center each spouse unit over the average of its children's centers
  // (a unit's children span its members' sub-couples), then resolve overlaps
  // once more.
  const childrenByUnit = new Map<number, KinshipNode[][]>();
  for (const gen of generations) {
    childrenByUnit.set(
      gen,
      assignChildren(unitsByGen.get(gen)!, parentsOf, byId),
    );
  }
  for (const gen of generations) {
    const units = unitsByGen.get(gen)!;
    const children = childrenByUnit.get(gen)!;
    units.forEach((unit, i) => {
      const kids = children[i];
      if (kids.length === 0) return;
      const avg =
        kids.reduce((a, k) => a + (xs.get(k.id) ?? 0) + NODE_W / 2, 0) /
        kids.length;
      const current =
        unit.reduce((a, m) => a + (xs.get(m.id) ?? 0) + NODE_W / 2, 0) /
        unit.length;
      const delta = Math.round(avg - current);
      if (delta === 0) return;
      for (const member of unit) {
        xs.set(member.id, (xs.get(member.id) ?? 0) + delta);
      }
    });
  }
  for (const gen of generations) {
    resolveOverlaps(unitsByGen.get(gen)!, xs);
  }

  return nodes.map((n) => ({
    node: n,
    x: xs.get(n.id) ?? 0,
    y: n.generation * ROW_H,
  }));
}

/**
 * Shift units right, in row order, until no two overlap. Units move as rigid
 * blocks, so spouse adjacency survives. xs must be filled for every member.
 */
function resolveOverlaps(
  units: KinshipNode[][],
  xs: Map<string, number>,
): void {
  const unitWidth = (unit: KinshipNode[]) =>
    unit.length * NODE_W + (unit.length - 1) * GAP_X;
  // Left-to-right by current x; ties keep unit order.
  const order = units
    .map((unit, index) => ({ unit, index }))
    .sort(
      (a, b) =>
        Math.min(...a.unit.map((n) => xs.get(n.id) ?? 0)) -
          Math.min(...b.unit.map((n) => xs.get(n.id) ?? 0)) ||
        a.index - b.index,
    );
  let prevRight = -Infinity;
  for (const { unit } of order) {
    const left = Math.min(...unit.map((n) => xs.get(n.id) ?? 0));
    const minLeft =
      prevRight === -Infinity ? left : Math.max(left, prevRight + GAP_X);
    if (minLeft !== left) {
      const delta = minLeft - left;
      for (const n of unit) xs.set(n.id, (xs.get(n.id) ?? 0) + delta);
    }
    prevRight = minLeft + unitWidth(unit);
  }
}

/**
 * Ancestor pyramid: root at the bottom row, each ancestor generation one
 * centred row above. Ahnentafel slot numbering: root = 1; for a node n, its
 * FAMC husband gets slot 2n and wife 2n+1, whether or not the person exists —
 * missing parents leave gaps so rows stay symmetric. A person reached twice
 * (pedigree collapse) keeps the first slot. Only the root and its ancestors
 * (generation <= 0) are placed: x = (i - (count - 1) / 2) * COL_W within the
 * slot-sorted row, y = generation * ROW_H. Pure and deterministic.
 */
export function pyramidLayout(
  data: GedcomData,
  nodes: KinshipNode[],
  edges: KinshipEdge[],
): PositionedNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const root = nodes.find((n) => n.role === "root");
  if (!root) return [];
  // Everyone but the root must arrive over a parent edge, so the pyramid
  // stays a subset of the diagram's connected blood line.
  const hasParentEdge = new Set(
    edges.filter((e) => e.kind === "parent").map((e) => e.to),
  );

  // FAMC parents in husband-then-wife order; empty when absent.
  const famcParents = (id: string): string[] => {
    const fam = data.families[data.individuals[id]?.familyAsChild ?? ""];
    return fam ? [fam.husbandId, fam.wifeId] : [];
  };

  // Walk upward from the root assigning slots. Slots keep counting through
  // missing parents; a person already slotted (pedigree collapse) keeps the
  // first slot and is not re-walked.
  const slotOf = new Map<string, number>([[root.id, 1]]);
  const queue: Array<{ id: string; slot: number }> = [{ id: root.id, slot: 1 }];
  while (queue.length > 0) {
    const { id, slot } = queue.shift()!;
    famcParents(id).forEach((parentId, i) => {
      if (!parentId) return;
      const childSlot = slot * 2 + i;
      if (slotOf.has(parentId)) return;
      slotOf.set(parentId, childSlot);
      if (byId.has(parentId) && hasParentEdge.has(parentId)) {
        queue.push({ id: parentId, slot: childSlot });
      }
    });
  }

  // Slot-sorted rows per generation (root at 0, ancestors above).
  const rows = new Map<number, KinshipNode[]>();
  for (const [id] of [...slotOf].sort((a, b) => a[1] - b[1])) {
    const node = byId.get(id);
    if (!node || node.generation > 0) continue;
    if (node.id !== root.id && !hasParentEdge.has(node.id)) continue;
    const row = rows.get(node.generation) ?? [];
    row.push(node);
    rows.set(node.generation, row);
  }

  const positioned: PositionedNode[] = [];
  for (const generation of [...rows.keys()].sort((a, b) => b - a)) {
    const row = rows.get(generation)!;
    row.forEach((node, i) => {
      positioned.push({
        node,
        x: (i - (row.length - 1) / 2) * COL_W,
        y: generation * ROW_H,
      });
    });
  }
  return positioned;
}

/**
 * Two-block family view for pyramid mode: the ahnentafel ancestor rows from
 * pyramidLayout (the root excluded) sit on top; the root plus every
 * non-ancestor member forms a bottom block laid out by `layout` and shifted
 * one row below the deepest ancestor row. Cross-block parent edges stay in
 * `edges` for the bus routing. Pure and deterministic.
 */
export function pyramidFamilyLayout(
  data: GedcomData,
  nodes: KinshipNode[],
  edges: KinshipEdge[],
): PositionedNode[] {
  const ancestors = pyramidLayout(data, nodes, edges).filter(
    (p) => p.node.role === "ancestor",
  );
  const block = layout(
    nodes.filter((n) => n.role !== "ancestor"),
    edges,
  );
  if (ancestors.length === 0) return block;
  const deepest = Math.max(...ancestors.map((p) => p.y));
  const shift = deepest + ROW_H - Math.min(...block.map((p) => p.y));
  return [
    ...ancestors,
    ...block.map((p) => ({ ...p, y: p.y + shift })),
  ];
}

/**
 * One family's bus routing: a stub from the parents' midpoint down to a
 *  horizontal bus, with vertical drops to each routed child. Pure geometry. */
export interface FamilyBusRoute {
  /** x of the vertical stub from the parents' midpoint. */
  stubX: number;
  /** y the stub starts at: bottom of the parents' row. */
  stubY: number;
  /** y of the horizontal bus line. */
  busY: number;
  /** Horizontal extent of the bus line. */
  busMinX: number;
  busMaxX: number;
  /** Vertical drops from the bus to each routed child's top center. */
  drops: { x: number; toY: number }[];
}

/** Direct parent→child vertical line for a single-parent aligned child. */
export interface DirectLine {
  x: number;
  fromY: number;
  toY: number;
}

export interface FamilyBusPlan {
  /** Single-parent children whose parent is horizontally aligned. */
  direct: DirectLine[];
  /** Bus routes for every other child, one per parent set. */
  buses: FamilyBusRoute[];
}

function busRoute(
  stubX: number,
  stubY: number,
  childTops: { x: number; toY: number }[],
): FamilyBusRoute {
  const childTopY = Math.min(...childTops.map((d) => d.toY));
  const xs = [stubX, ...childTops.map((d) => d.x)];
  return {
    stubX,
    stubY,
    busY: (stubY + childTopY) / 2,
    busMinX: Math.min(...xs),
    busMaxX: Math.max(...xs),
    drops: childTops,
  };
}

/**
 * Bus routing for parent-child edges: children sharing a placed parent set
 * get one stub from the parents' midpoint down to a horizontal bus between
 * the rows, plus vertical drops to each child — so parent-child connections
 * never cross. A child with exactly one placed parent gets a direct line
 * when aligned, else its own stub + bus at the parent's x. Pure and
 * deterministic.
 */
export function familyBusPlan(
  positioned: PositionedNode[],
  edges: KinshipEdge[],
): FamilyBusPlan {
  const kin = buildKinshipMaps(positioned.map((p) => p.node), edges);
  const posOf = new Map(positioned.map((p) => [p.node.id, p]));

  // Group children by their placed-parent set, so a couple's stub sits
  // between the actual parent nodes.
  const groups = new Map<
    string,
    { parents: PositionedNode[]; kids: PositionedNode[] }
  >();
  for (const p of positioned) {
    const parents = (kin.parentsOf.get(p.node.id) ?? [])
      .map((pid) => posOf.get(pid))
      .filter((parent): parent is PositionedNode => parent !== undefined);
    if (parents.length === 0) continue;
    const key = parents
      .map((parent) => parent.node.id)
      .sort()
      .join("|");
    const group = groups.get(key) ?? { parents, kids: [] };
    group.kids.push(p);
    groups.set(key, group);
  }

  const direct: DirectLine[] = [];
  const buses: FamilyBusRoute[] = [];
  for (const { parents, kids } of groups.values()) {
    if (parents.length === 1) {
      const parent = parents[0];
      const pc = parent.x + NODE_W / 2;
      for (const kid of kids) {
        const kidCx = kid.x + NODE_W / 2;
        if (pc === kidCx) {
          direct.push({ x: kidCx, fromY: parent.y + NODE_H, toY: kid.y });
        } else {
          buses.push(
            busRoute(pc, parent.y + NODE_H, [{ x: kidCx, toY: kid.y }]),
          );
        }
      }
      continue;
    }
    const stubY = Math.max(...parents.map((parent) => parent.y)) + NODE_H;
    const stubX =
      parents.reduce((a, parent) => a + parent.x + NODE_W / 2, 0) /
      parents.length;
    buses.push(
      busRoute(
        stubX,
        stubY,
        kids.map((kid) => ({ x: kid.x + NODE_W / 2, toY: kid.y })),
      ),
    );
  }
  // Stagger bus heights so neighbouring buses with close-by spans never
  // read as one continuous line. Buses are ordered by busMinX and each
  // greedily takes the first offset (0, then ±12, ±24, ±36) whose height
  // does not overlap an already-placed bus at that height; an offset only
  // applies while the bus stays strictly inside its row gap. The comparison
  // is global, not per stub row: buses from different row gaps can land on
  // the same height with overlapping spans (the pyramid's two blocks), and
  // they must stagger there too. Deterministic.
  const BUS_OFFSETS = [0, -12, 12, -24, 24, -36, 36];
  const ordered = [...buses].sort((a, b) => a.busMinX - b.busMinX);
  const placed: { y: number; minX: number; maxX: number }[] = [];
  for (const bus of ordered) {
    const base = bus.busY;
    const childTopY = Math.min(...bus.drops.map((d) => d.toY));
    let offset = 0;
    let fewest = Infinity;
    let anyInGap = false;
    for (const candidate of BUS_OFFSETS) {
      const y = base + candidate;
      // Keep the bus strictly inside the row gap.
      if (y <= bus.stubY || y >= childTopY) continue;
      anyInGap = true;
      const overlaps = placed.filter(
        (p) =>
          p.y === y && p.minX < bus.busMaxX && bus.busMinX < p.maxX,
      ).length;
      if (overlaps === 0) {
        offset = candidate;
        break;
      }
      if (overlaps < fewest) {
        fewest = overlaps;
        offset = candidate;
      }
    }
    // No stagger offset fits the gap (a big drag can even invert it, leaving
    // zero or negative gap width): nudge the bus a pixel off both bounds so
    // it stays strictly between them, never sitting on a node row.
    const lo = Math.min(bus.stubY, childTopY);
    const hi = Math.max(bus.stubY, childTopY);
    const mid = (bus.stubY + childTopY) / 2;
    bus.busY =
      anyInGap
        ? base + offset
        : mid === lo || mid === hi
          ? Math.min(lo + 1, hi - 1)
          : mid;
    placed.push({ y: bus.busY, minX: bus.busMinX, maxX: bus.busMaxX });
  }
  return { direct, buses };
}

/**
 * One drawn primitive of a bus route: a straight line or the three points a
 * rounded corner curve is built from (fed to roundedPath unchanged).
 */
export type BusEdgeSegment =
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; cap?: boolean }
  | { kind: "curve"; points: Point[] };

const BUS_CAP_LEN = 8;

/**
 * Drawing primitives for one bus route: the stub, the bus horizontal, the
 * drops and the 8px end caps. Every straight portion starts exactly where
 * its rounded curve ends (the radius is clamped like roundedPath does), so
 * no bend leaves a gap. Each vertical touches the box edge facing the bus:
 * normally the parent's bottom and the child's top; an inverted drag (the
 * child row above the stub row) flips the stub to the parent's top edge and
 * the drops to the child's bottom edges, keeping the bus strictly inside the
 * row gap. Pure.
 */
export function busEdgeSegments(bus: FamilyBusRoute): BusEdgeSegment[] {
  const R = EDGE_CORNER_R;
  const childTop = Math.min(...bus.drops.map((d) => d.toY));
  const inverted = childTop < bus.stubY;
  // The stub touches the parent edge facing the bus; when the gap inverts
  // that is the parent's top edge.
  const stubTopY = inverted ? bus.stubY - NODE_H : bus.stubY;
  const stubAtEnd =
    (bus.stubX === bus.busMinX || bus.stubX === bus.busMaxX) &&
    bus.busMinX !== bus.busMaxX;
  const segments: BusEdgeSegment[] = [];
  const line = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    cap = false,
  ) => segments.push({ kind: "line", x1, y1, x2, y2, cap });

  // A stub only exists when the bus sits on the far side of the parent edge
  // it touches; a drag that pushes the bus into the parent's own box span
  // leaves the bus and drops drawn, without a stub (logged limit).
  const stubUsable = inverted ? stubTopY > bus.busY : bus.busY > stubTopY;
  if (stubAtEnd && stubUsable) {
    // The corner sits at the bus end: the curve leaves the bus on the
    // interior side and turns toward the stub. The curve gets the full
    // stub length, so roundedPath's own clamp decides the radius and the
    // straight portion starts exactly where the curve ends.
    const dir = bus.stubX === bus.busMinX ? 1 : -1;
    const stubLen = Math.abs(bus.busY - stubTopY);
    const r = cornerRadius(stubLen, R, R);
    if (inverted) {
      // Bus above, stub below: the curve turns down from the bus, then the
      // straight stub runs down to the parent's top edge.
      segments.push({
        kind: "curve",
        points: [
          { x: bus.stubX + dir * R, y: bus.busY },
          { x: bus.stubX, y: bus.busY },
          { x: bus.stubX, y: stubTopY },
        ],
      });
      if (stubTopY > bus.busY + r) line(bus.stubX, bus.busY + r, bus.stubX, stubTopY);
    } else {
      // Bus below, stub above: the straight stub runs down to the bend, the
      // curve turns onto the bus.
      if (bus.busY - r > stubTopY) line(bus.stubX, stubTopY, bus.stubX, bus.busY - r);
      segments.push({
        kind: "curve",
        points: [
          { x: bus.stubX, y: stubTopY },
          { x: bus.stubX, y: bus.busY },
          { x: bus.stubX + dir * R, y: bus.busY },
        ],
      });
    }
  } else if (stubUsable) {
    // The stub meets the bus mid-span: one straight vertical, no bend.
    line(
      bus.stubX,
      Math.min(stubTopY, bus.busY),
      bus.stubX,
      Math.max(stubTopY, bus.busY),
    );
  }
  // The bus horizontal stays full-length underneath everything.
  line(bus.busMinX, bus.busY, bus.busMaxX, bus.busY);

  for (const drop of bus.drops) {
    // The drop touches the child edge facing the bus: normally the top,
    // the bottom when the child sits above the bus.
    const dropEndY = drop.toY < bus.busY ? drop.toY + NODE_H : drop.toY;
    if (drop.x === bus.stubX || bus.busMinX === bus.busMaxX) {
      // Straight through the bus: no elbow to round.
      line(drop.x, bus.busY, drop.x, dropEndY);
      continue;
    }
    // The curve approaches the drop from the stub's side of the bend. It
    // gets the full riser length, so roundedPath's own clamp decides the
    // radius and the straight riser starts exactly where the curve ends.
    const fromX = drop.x + (bus.stubX > drop.x ? R : -R);
    const outLen = Math.abs(dropEndY - bus.busY);
    const r = cornerRadius(R, outLen, R);
    const sign = dropEndY > bus.busY ? 1 : -1;
    segments.push({
      kind: "curve",
      points: [
        { x: fromX, y: bus.busY },
        { x: drop.x, y: bus.busY },
        { x: drop.x, y: dropEndY },
      ],
    });
    if (outLen > r) line(drop.x, bus.busY + sign * r, drop.x, dropEndY);
  }

  // End caps: short ticks at both bus ends, so buses sharing a height read
  // as separate brackets instead of one continuous line.
  line(bus.busMinX, bus.busY, bus.busMinX, bus.busY + BUS_CAP_LEN, true);
  line(bus.busMaxX, bus.busY, bus.busMaxX, bus.busY + BUS_CAP_LEN, true);
  return segments;
}

/** Axis-aligned rectangle in world units. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * True when the segment (x1,y1)–(x2,y2) overlaps the rect with positive
 * length (through the interior or along an edge). A single-point touch,
 * e.g. grazing a corner, is not an intersection. Liang–Barsky clipping;
 * pure.
 */
export function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: Box,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  // clip(p, q): reject when the segment misses, else shrink [t0, t1].
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (!clip(-dx, x1 - rect.x)) return false;
  if (!clip(dx, rect.x + rect.width - x1)) return false;
  if (!clip(-dy, y1 - rect.y)) return false;
  if (!clip(dy, rect.y + rect.height - y1)) return false;
  return t0 < t1;
}

/**
 * Clearance bands for an elbow link, in tried order: below the lower box,
 * then above the upper box. The first band with no intersections wins.
 */
export const SPOUSE_ELBOW_BANDS = [12, 40, 68, 96, -12, -40] as const;

/**
 * Horizontal-overlap fraction at which deeply overlapping spouse boxes hide
 * the dashed link: past this, the boxes read as touching and the mauve
 * partner outline already says "married". shortcut: span-based only — a
 * vertical-only overlap never hides the link. Upgrade if vertical drag
 * stacks turn out to bury links too.
 */
export const SPOUSE_OVERLAP_SKIP = 0.4;

/**
 * True when the two spouse boxes overlap so deeply that the dashed link
 * between them would be buried: horizontal overlap exceeds 40% of the
 * boxes' edge-to-edge span (their left-edge distance). `left` must be the
 * box with the smaller x. Pure.
 */
export function spouseLinkHidden(
  left: PositionedNode,
  right: PositionedNode,
): boolean {
  const overlap = left.x + NODE_W - right.x;
  if (overlap <= 0) return false;
  return overlap > SPOUSE_OVERLAP_SKIP * (right.x - left.x);
}

export type SpouseLinkRoute =
  | { kind: "straight"; from: Point; to: Point }
  | { kind: "elbow"; points: Point[] };

/**
 * Number of third-node rects the elbow's three segments (both risers and
 * the horizontal run) intersect. Pure.
 */
function elbowIntersectionCount(
  points: Point[],
  others: PositionedNode[],
): number {
  let hits = 0;
  for (const o of others) {
    const rect: Box = { x: o.x, y: o.y, width: NODE_W, height: NODE_H };
    for (let i = 0; i < points.length - 1; i++) {
      if (
        segmentIntersectsRect(
          points[i].x,
          points[i].y,
          points[i + 1].x,
          points[i + 1].y,
          rect,
        )
      ) {
        hits++;
        break; // Count each blocking rect once, per its first hit.
      }
    }
  }
  return hits;
}

/**
 * Spouse link routing between two placed nodes. Straight horizontal only
 * when both boxes share the same y; every other case is a rounded elbow
 * (the links are never diagonal). The risers attach at each box's inner
 * vertical edge — the side facing the partner — so they fall in the gap
 * between the couple instead of through the card below. Candidate run
 * heights try SPOUSE_ELBOW_BANDS in order: below the lower box's bottom
 * edge (+12, +40, +68, +96), then above the upper box's top edge (-12,
 * -40). Each candidate scores by how many third rects the whole route
 * intersects; the first zero wins, else the fewest. The two endpoints'
 * own boxes never count as obstacles. Pure.
 */
export function spouseLinkRoute(
  left: PositionedNode,
  right: PositionedNode,
  others: PositionedNode[],
): SpouseLinkRoute {
  const straight: SpouseLinkRoute = {
    kind: "straight",
    from: { x: left.x + NODE_W, y: left.y + NODE_H / 2 },
    to: { x: right.x, y: right.y + NODE_H / 2 },
  };
  if (left.y === right.y) return straight;
  // Inner edges: the side of each box facing the partner.
  const leftInnerX = left.x + NODE_W;
  const rightInnerX = right.x;
  const lowerBottom = Math.max(left.y, right.y) + NODE_H;
  const upperTop = Math.min(left.y, right.y);
  let best: Point[] = [];
  let fewest = Infinity;
  for (const band of SPOUSE_ELBOW_BANDS) {
    // Positive bands sit below the lower box; negative above the upper.
    const below = band > 0;
    const clearY = below ? lowerBottom + band : upperTop + band;
    const points: Point[] = [
      { x: leftInnerX, y: left.y + (below ? NODE_H : 0) },
      { x: leftInnerX, y: clearY },
      { x: rightInnerX, y: clearY },
      { x: rightInnerX, y: right.y + (below ? NODE_H : 0) },
    ];
    const hits = elbowIntersectionCount(points, others);
    if (hits === 0) return { kind: "elbow", points };
    if (hits < fewest) {
      fewest = hits;
      best = points;
    }
  }
  return { kind: "elbow", points: best };
}

interface Pt {
  x: number;
  y: number;
}

function orientation(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** True when segments cross at a point interior to both (shared endpoints
 *  and collinear touches do not count as crossings). */
function segmentsCross(a1: Pt, a2: Pt, b1: Pt, b2: Pt): boolean {
  const d1 = orientation(b1, b2, a1);
  const d2 = orientation(b1, b2, a2);
  const d3 = orientation(a1, a2, b1);
  const d4 = orientation(a1, a2, b2);
  return (
    ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  );
}

/**
 * Number of parent-edge crossings: each parent edge is the segment from the
 * parent's bottom-center to the child's top-center; count pairs of segments
 * that cross. Pure, for tests.
 */
export function countEdgeCrossings(
  positions: Map<string, Pt>,
  edges: KinshipEdge[],
): number {
  const segments: [Pt, Pt][] = [];
  for (const e of edges) {
    if (e.kind !== "parent") continue;
    const parent = positions.get(e.to);
    const child = positions.get(e.from);
    if (!parent || !child) continue;
    segments.push([
      { x: parent.x + NODE_W / 2, y: parent.y + NODE_H },
      { x: child.x + NODE_W / 2, y: child.y },
    ]);
  }
  let count = 0;
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      if (segmentsCross(segments[i][0], segments[i][1], segments[j][0], segments[j][1])) {
        count++;
      }
    }
  }
  return count;
}