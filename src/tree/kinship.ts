import type { GedcomData, Individual } from "../gedcom";

export type KinshipRole =
  | "root"
  | "ancestor"
  | "sibling"
  | "spouse"
  | "descendant"
  | "relative";

export interface KinshipNode {
  id: string;
  person: Individual;
  /** Root is 0; ancestors are negative; descendants are positive. */
  generation: number;
  role: KinshipRole;
}

/**
 * "family" (default): the whole connected component. "spine": the clean
 * blood line only — root, ancestors, descendants, the root's siblings, and
 * the spouses of those people.
 */
export type KinshipScope = "spine" | "family";

export interface KinshipEdge {
  from: string;
  to: string;
  /** "parent" edges point child → parent; "spouse" edges are undirected. */
  kind: "parent" | "spouse";
}

export interface KinshipDiagram {
  nodes: KinshipNode[];
  edges: KinshipEdge[];
}

/**
 * Two scopes over `rootId`. "family" (default): the whole connected family
 * component — everyone reachable over undirected parent-child links (FAMC
 * and FAM CHID, both directions) and spouse links (both directions): both
 * marriages and all their children, siblings' families, in-laws and cousins.
 * The spouse's own parents ARE included. "spine": the clean blood line —
 * root, ancestors via FAMC, descendants via CHID, the root's siblings, and
 * the spouses of any of those; in-laws, cousins and every other non-blood-
 * line chain are left out. A shared ancestor (pedigree collapse) is one node
 * in both scopes. Cycle-safe against malformed data via the visited set.
 *
 * Roles keep the blood-line first: "ancestor" and "descendant" are the old
 * FAMC/CHID walks, "sibling" shares at least one parent with the root.
 * Partners with no blood-line role get "spouse" only when their spouse link
 * touches a blood-line person; everyone else (cousins, in-laws, step-children
 * of spouses, ...) is "relative". Partner status is shown by the view, not
 * by the role.
 *
 * Node order is deterministic: root, ancestors, siblings, descendants, then
 * the rest in component-discovery order.
 */
export function buildKinship(
  data: GedcomData,
  rootId: string,
  scope: KinshipScope = "family",
): KinshipDiagram {
  const nodes: KinshipNode[] = [];
  const byId = new Map<string, KinshipNode>();
  const edges: KinshipEdge[] = [];
  const edgeSeen = new Set<string>();

  if (!data.individuals[rootId]) return { nodes, edges };

  function addNode(
    id: string,
    generation: number,
    role: KinshipRole,
  ): KinshipNode | null {
    const person = data.individuals[id];
    if (!person) return null;
    const node: KinshipNode = { id, person, generation, role };
    byId.set(id, node);
    nodes.push(node);
    return node;
  }

  function addEdge(from: string, to: string, kind: "parent" | "spouse"): void {
    // Spouse edges are undirected: canonicalize so duplicates collapse.
    const key =
      kind === "spouse"
        ? `s|${[from, to].sort().join("|")}`
        : `p|${from}>${to}`;
    if (edgeSeen.has(key)) return;
    edgeSeen.add(key);
    edges.push({ from, to, kind });
  }

  /** The parents listed in a person's FAMC family, in husband-then-wife order. */
  function parentsOf(id: string): string[] {
    const person = data.individuals[id];
    if (!person) return [];
    const fam = data.families[person.familyAsChild];
    if (!fam) return [];
    return [fam.husbandId, fam.wifeId];
  }

  /**
   * Connected component of `rootId` over undirected adjacency: parent-child
   * links both ways (FAMC and FAM CHID) and spouse links. Each family a
   * person is referenced in (FAMC or FAMS) brings in all its members —
   * spouses and co-children alike — so siblings' families and a spouse's
   * other family are reached even when reverse links are missing. The
   * visited set keeps FAMC/CHID cycles safe. Returns ids in discovery order,
   * root first.
   */
  const component: string[] = [rootId];
  const inComponent = new Set<string>([rootId]);
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const person = data.individuals[id];
    const candidates: string[] = [];
    const famIds = [person.familyAsChild, ...person.familiesAsSpouse];
    for (const famId of famIds) {
      const fam = data.families[famId];
      if (!fam) continue;
      candidates.push(fam.husbandId, fam.wifeId, ...fam.childIds);
    }
    for (const next of candidates) {
      if (!next || inComponent.has(next) || !data.individuals[next]) continue;
      inComponent.add(next);
      component.push(next);
      queue.push(next);
    }
  }

  if (scope === "spine") {
    // Blood line: root, FAMC ancestors, CHID descendants and the root's
    // siblings (sharing at least one parent with the root).
    const blood = new Set<string>([rootId]);
    const up: string[] = [rootId];
    while (up.length > 0) {
      for (const parentId of parentsOf(up.shift()!)) {
        if (!parentId || blood.has(parentId)) continue;
        if (!data.individuals[parentId]) continue;
        blood.add(parentId);
        up.push(parentId);
      }
    }
    const down: string[] = [rootId];
    while (down.length > 0) {
      const id = down.shift()!;
      for (const famId of data.individuals[id].familiesAsSpouse) {
        const fam = data.families[famId];
        if (!fam) continue;
        for (const childId of fam.childIds) {
          if (!data.individuals[childId] || blood.has(childId)) continue;
          blood.add(childId);
          down.push(childId);
        }
      }
    }
    const rootParents = new Set(parentsOf(rootId));
    for (const id of component) {
      if (id === rootId || blood.has(id)) continue;
      if (parentsOf(id).some((p) => p && rootParents.has(p))) blood.add(id);
    }
    // Spouses of blood-line people join the spine; nobody else does, so
    // in-law chains (spouse's parents, siblings' descendants' families)
    // stay out.
    const keep = new Set(blood);
    for (const id of component) {
      if (!blood.has(id)) continue;
      for (const famId of data.individuals[id].familiesAsSpouse) {
        const fam = data.families[famId];
        if (!fam) continue;
        const partnerId =
          fam.husbandId === id ? fam.wifeId : fam.husbandId;
        if (partnerId && data.individuals[partnerId]) keep.add(partnerId);
      }
    }
    const narrowed = component.filter((id) => keep.has(id));
    component.length = 0;
    component.push(...narrowed);
    inComponent.clear();
    for (const id of narrowed) inComponent.add(id);
  }

  // Roles and generations. Blood-line walks keep their old semantics; the
  // visited sets make them safe over the (larger) component.
  const genOf = new Map<string, number>([[rootId, 0]]);
  const roleOf = new Map<string, KinshipRole>([[rootId, "root"]]);

  // Ancestors upward via FAMC: generation is -depth from the root.
  const upQueue: Array<[string, number]> = [[rootId, 0]];
  while (upQueue.length > 0) {
    const [id, gen] = upQueue.shift()!;
    for (const parentId of parentsOf(id)) {
      if (!parentId || parentId === rootId || genOf.has(parentId)) continue;
      genOf.set(parentId, gen - 1);
      roleOf.set(parentId, "ancestor");
      upQueue.push([parentId, gen - 1]);
    }
  }

  // Descendants downward via FAM CHID: generation is +depth from the root.
  const downQueue: string[] = [rootId];
  while (downQueue.length > 0) {
    const id = downQueue.shift()!;
    for (const famId of data.individuals[id].familiesAsSpouse) {
      const fam = data.families[famId];
      if (!fam) continue;
      for (const childId of fam.childIds) {
        if (!inComponent.has(childId) || genOf.has(childId)) continue;
        genOf.set(childId, genOf.get(id)! + 1);
        roleOf.set(childId, "descendant");
        downQueue.push(childId);
      }
    }
  }

  // Siblings: component members sharing at least one parent with the root
  // (the root's FAMC parents; this also catches half-siblings from another
  // family). Blood-line roles win, so already-assigned ids keep theirs.
  const rootParents = new Set(parentsOf(rootId));
  for (const id of component) {
    if (roleOf.has(id) || id === rootId) continue;
    if (parentsOf(id).some((p) => p && rootParents.has(p))) {
      genOf.set(id, 0);
      roleOf.set(id, "sibling");
    }
  }

  // Generations for everyone else: spread outward from the blood-line nodes
  // — a spouse sits at the partner's generation, a child one below its
  // parent, a parent one above its child. First assignment wins; anything
  // still unassigned (disconnected malformed data) falls back to 0.
  const rest = new Set(component.filter((id) => !genOf.has(id)));
  const spreadQueue: string[] = component.filter((id) => genOf.has(id));
  while (spreadQueue.length > 0) {
    const id = spreadQueue.shift()!;
    const gen = genOf.get(id)!;
    const person = data.individuals[id];
    const steps: Array<[string, number]> = [];
    for (const parentId of parentsOf(id)) steps.push([parentId, gen - 1]);
    for (const famId of person.familiesAsSpouse) {
      const fam = data.families[famId];
      if (!fam) continue;
      const partnerId =
        fam.husbandId === id ? fam.wifeId : fam.husbandId;
      if (partnerId) steps.push([partnerId, gen]);
      for (const childId of fam.childIds) steps.push([childId, gen + 1]);
    }
    for (const [nextId, nextGen] of steps) {
      if (!nextId || !rest.delete(nextId)) continue;
      genOf.set(nextId, nextGen);
      spreadQueue.push(nextId);
    }
  }



  // Post-pass, once every blood-line role is final: a partner with no
  // blood-line role keeps "spouse" only when one of its spouse links touches
  // a blood-line person. Two in-laws married to each other (neither linked
  // to the blood line) therefore stay neutral "relative".
  const BLOOD_LINE = new Set<KinshipRole>([
    "root",
    "ancestor",
    "sibling",
    "descendant",
  ]);
  const spousesOf = new Map<string, string[]>();
  for (const id of component) {
    for (const famId of data.individuals[id].familiesAsSpouse) {
      const fam = data.families[famId];
      if (!fam) continue;
      const partnerId =
        fam.husbandId === id ? fam.wifeId : fam.husbandId;
      if (!partnerId || partnerId === id || !inComponent.has(partnerId)) {
        continue;
      }
      const partners = spousesOf.get(id);
      if (partners) {
        partners.push(partnerId);
      } else {
        spousesOf.set(id, [partnerId]);
      }
    }
  }
  for (const id of component) {
    if (roleOf.has(id)) continue;
    const touchesBloodLine = (spousesOf.get(id) ?? []).some((partnerId) =>
      BLOOD_LINE.has(roleOf.get(partnerId)!),
    );
    roleOf.set(id, touchesBloodLine ? "spouse" : "relative");
  }

  // Create nodes in the documented order: root, ancestors, siblings,
  // descendants, then the rest in component-discovery order.
  addNode(rootId, 0, "root")!;
  for (const id of component) {
    if (roleOf.get(id) === "ancestor") addNode(id, genOf.get(id)!, "ancestor");
  }
  for (const id of component) {
    if (roleOf.get(id) === "sibling") addNode(id, genOf.get(id)!, "sibling");
  }
  for (const id of component) {
    if (roleOf.get(id) === "descendant") {
      addNode(id, genOf.get(id)!, "descendant");
    }
  }
  for (const id of component) {
    if (roleOf.get(id) === "spouse" || roleOf.get(id) === "relative") {
      addNode(id, genOf.get(id) ?? 0, roleOf.get(id)!);
    }
  }

  // Parent edges: child → each listed parent, from both the FAMC family and
  // the families the person appears as spouse in. A shared ancestor
  // (pedigree collapse) keeps one incoming edge per path.
  for (const id of component) {
    for (const parentId of parentsOf(id)) {
      if (parentId && inComponent.has(parentId)) {
        addEdge(id, parentId, "parent");
      }
    }
    for (const famId of data.individuals[id].familiesAsSpouse) {
      const fam = data.families[famId];
      if (!fam) continue;
      for (const childId of fam.childIds) {
        if (!inComponent.has(childId)) continue;
        for (const parentId of [fam.husbandId, fam.wifeId]) {
          if (parentId && inComponent.has(parentId)) {
            addEdge(childId, parentId, "parent");
          }
        }
      }
    }
  }

  // Spouse edges between included partners.
  for (const famId of Object.keys(data.families)) {
    const fam = data.families[famId];
    if (
      fam.husbandId &&
      fam.wifeId &&
      fam.husbandId !== fam.wifeId &&
      inComponent.has(fam.husbandId) &&
      inComponent.has(fam.wifeId)
    ) {
      addEdge(fam.husbandId, fam.wifeId, "spouse");
    }
  }

  return { nodes, edges };
}
