import type { GedcomData } from "../gedcom";
import type { KinshipEdge, KinshipNode, KinshipRole } from "./kinship";

export const NODE_W = 200;
export const NODE_H = 76;
export const GAP_X = 24;
export const GAP_Y = 80;
export const COL_W = NODE_W + GAP_X;
export const ROW_H = NODE_H + GAP_Y;

/** Roles that keep a unit in the blood line; the rest may be placed outwards. */
const BLOOD_ROLES = new Set<KinshipRole>([
  "root",
  "ancestor",
  "sibling",
  "descendant",
]);

/**
 * Outward distance from the anchor's centre to a side unit's centre: one node
 * width plus two columns, so the unit always clears the root's own family
 * block (root plus one spouse column each side).
 */
const SIDE_OFFSET = NODE_W + 2 * COL_W;

export interface PositionedNode {
  node: KinshipNode;
  /** Left edge in pixels. */
  x: number;
  /** Top edge in pixels; one row per generation. */
  y: number;
}

/** A placed family group: the spouse unit's nodes and their hull rect. */
export interface FamilyGroup {
  ids: string[];
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Kinship {
  byId: Map<string, KinshipNode>;
  parentsOf: Map<string, string[]>;
  childrenOf: Map<string, string[]>;
  partnersOf: Map<string, string[]>;
}

function buildKinshipMaps(nodes: KinshipNode[], edges: KinshipEdge[]): Kinship {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parentsOf = new Map<string, string[]>();
  const childrenOf = new Map<string, string[]>();
  const partnersOf = new Map<string, string[]>();
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    if (e.kind === "parent") {
      // Edges point child → parent.
      const list = parentsOf.get(e.from) ?? [];
      list.push(e.to);
      parentsOf.set(e.from, list);
      const kids = childrenOf.get(e.to) ?? [];
      kids.push(e.from);
      childrenOf.set(e.to, kids);
    } else {
      const a = partnersOf.get(e.from) ?? [];
      a.push(e.to);
      partnersOf.set(e.from, a);
      const b = partnersOf.get(e.to) ?? [];
      b.push(e.from);
      partnersOf.set(e.to, b);
    }
  }
  return { byId, parentsOf, childrenOf, partnersOf };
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

  // Side families last: units with no blood-line member move outwards, next
  // to the blood-line node they connect to. Hulls and fit bounds derive from
  // the positioned nodes, so they follow automatically.
  placeSideUnits(nodes, kin, unitsByGen, xs);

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
 * Side families: a unit with no blood-line member (in-law families) is moved
 * outwards, centred SIDE_OFFSET from the anchor's centre — right when the
 * anchor is at or right of the root's centre, left otherwise. The anchor is
 * the blood-line node the unit reaches over a spouse edge, or the blood-line
 * spouse of a member's child (the in-law-parents case). Side units never move
 * blood-line units; overlapping side units stack further outwards. Pure and
 * deterministic.
 */
function placeSideUnits(
  nodes: KinshipNode[],
  kin: Kinship,
  unitsByGen: Map<number, KinshipNode[][]>,
  xs: Map<string, number>,
): void {
  const root = nodes.find((n) => n.role === "root");
  if (!root) return;
  const { byId, partnersOf, childrenOf } = kin;
  const rootCenter = (xs.get(root.id) ?? 0) + NODE_W / 2;

  const unitWidth = (unit: KinshipNode[]) =>
    unit.length * NODE_W + (unit.length - 1) * GAP_X;
  const unitLeft = (unit: KinshipNode[]) =>
    Math.min(...unit.map((n) => xs.get(n.id) ?? 0));

  interface SideUnit {
    unit: KinshipNode[];
    gen: number;
    dir: 1 | -1;
    desiredLeft: number;
  }
  const sideUnits: SideUnit[] = [];
  const sideSet = new Set<KinshipNode[]>();
  for (const [gen, units] of unitsByGen) {
    for (const unit of units) {
      if (unit.some((n) => BLOOD_ROLES.has(n.role))) continue;
      // Anchor: a blood-line spouse of a member, else the blood-line spouse
      // of a member's child.
      let anchor: KinshipNode | undefined;
      for (const m of unit) {
        for (const pid of partnersOf.get(m.id) ?? []) {
          const p = byId.get(pid);
          if (p && BLOOD_ROLES.has(p.role)) {
            anchor = p;
            break;
          }
        }
        if (anchor) break;
        for (const childId of childrenOf.get(m.id) ?? []) {
          for (const sid of partnersOf.get(childId) ?? []) {
            const s = byId.get(sid);
            if (s && BLOOD_ROLES.has(s.role)) {
              anchor = s;
              break;
            }
          }
          if (anchor) break;
        }
        if (anchor) break;
      }
      if (!anchor) continue;
      sideSet.add(unit);
      const anchorCenter = (xs.get(anchor.id) ?? 0) + NODE_W / 2;
      const dir: 1 | -1 = anchorCenter >= rootCenter ? 1 : -1;
      const desiredCenter = anchorCenter + dir * SIDE_OFFSET;
      sideUnits.push({
        unit,
        gen,
        dir,
        desiredLeft: desiredCenter - unitWidth(unit) / 2,
      });
    }
  }
  if (sideUnits.length === 0) return;

  // Immovable obstacles: blood-line unit spans per generation.
  const obstacles = new Map<number, [number, number][]>();
  for (const [gen, units] of unitsByGen) {
    obstacles.set(
      gen,
      units
        .filter((u) => !sideSet.has(u))
        .map((u): [number, number] => {
          const left = unitLeft(u);
          return [left, left + unitWidth(u)];
        }),
    );
  }

  // Place in desired-x order (ties keep generation/unit order); push each
  // unit outwards until it clears every span already in its row.
  sideUnits.sort((a, b) => a.desiredLeft - b.desiredLeft);
  for (const { unit, gen, dir, desiredLeft } of sideUnits) {
    const width = unitWidth(unit);
    let left = desiredLeft;
    let moved = true;
    while (moved) {
      moved = false;
      for (const [lo, hi] of obstacles.get(gen) ?? []) {
        if (left < hi + GAP_X && lo < left + width + GAP_X) {
          left =
            dir === 1
              ? Math.max(left, hi + GAP_X)
              : Math.min(left, lo - GAP_X - width);
          moved = true;
        }
      }
    }
    const delta = left - unitLeft(unit);
    if (delta !== 0) {
      for (const n of unit) xs.set(n.id, (xs.get(n.id) ?? 0) + delta);
    }
    // gen comes from unitsByGen, so the obstacle list always exists.
    obstacles.get(gen)!.push([left, left + width]);
  }
}

/**
 * Side families: a unit with no blood-line member (in-law families) is moved}

/**
 * Family-group hulls: one soft rectangle per spouse unit, covering the unit's
 * nodes alone — children stay outside, so a person who is a child in one family
 * and a spouse in another never sits inside two overlapping hulls. Pure and
 * deterministic.
 */
export function familyGroups(
  positioned: PositionedNode[],
  edges: KinshipEdge[],
): FamilyGroup[] {
  const nodes = positioned.map((p) => p.node);
  const kin = buildKinshipMaps(nodes, edges);
  const posOf = new Map(positioned.map((p) => [p.node.id, p]));

  const rows = new Map<number, KinshipNode[]>();
  for (const n of nodes) {
    const list = rows.get(n.generation) ?? [];
    list.push(n);
    rows.set(n.generation, list);
  }

  const PAD = 10;
  const groups: FamilyGroup[] = [];
  // Units across generations, in generation then row order.
  const generations = [...rows.keys()].sort((a, b) => a - b);
  for (const gen of generations) {
    const units = buildUnits(rows.get(gen)!, kin);
    const children = assignChildren(units, kin.parentsOf, kin.byId);
    units.forEach((unit, i) => {
      // A lone node with no children is not a family group: hulls wrap only
      // spouse units, so it stands alone as a bare node.
      if (unit.length === 1 && children[i].length === 0) return;
      const ids = unit.map((n) => n.id);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const id of ids) {
        const p = posOf.get(id);
        if (!p) continue;
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x + NODE_W);
        maxY = Math.max(maxY, p.y + NODE_H);
      }
      if (minX === Infinity) return;
      groups.push({
        ids,
        x: minX - PAD,
        y: minY - PAD,
        width: maxX - minX + 2 * PAD,
        height: maxY - minY + 2 * PAD,
      });
    });
  }
  return groups;
}

/** One family's bus routing: a stub from the parents' midpoint down to a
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
  // Stagger bus heights within each row gap so neighbouring buses with
  // close-by spans never read as one continuous line. Buses are grouped by
  // their stub row, ordered by busMinX, and each greedily takes the first
  // offset (0, then ±12, ±24, ±36) whose height does not overlap an
  // already-placed bus at that height; an offset only applies while the
  // bus stays strictly inside the row gap. Deterministic.
  const BUS_OFFSETS = [0, -12, 12, -24, 24, -36, 36];
  const bands = new Map<number, FamilyBusRoute[]>();
  for (const bus of buses) {
    const band = bands.get(bus.stubY) ?? [];
    band.push(bus);
    bands.set(bus.stubY, band);
  }
  for (const band of bands.values()) {
    band.sort((a, b) => a.busMinX - b.busMinX);
    const placed: { y: number; minX: number; maxX: number }[] = [];
    for (const bus of band) {
      const base = bus.busY;
      const childTopY = Math.min(...bus.drops.map((d) => d.toY));
      let offset = 0;
      let fewest = Infinity;
      for (const candidate of BUS_OFFSETS) {
        const y = base + candidate;
        // Keep the bus strictly inside the row gap.
        if (y <= bus.stubY || y >= childTopY) continue;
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
      bus.busY = base + offset;
      placed.push({ y: bus.busY, minX: bus.busMinX, maxX: bus.busMaxX });
    }
  }
  return { direct, buses };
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