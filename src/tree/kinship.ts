import type { GedcomData, Individual } from "../gedcom";

export type KinshipRole =
  | "root"
  | "ancestor"
  | "sibling"
  | "spouse"
  | "descendant";

export interface KinshipNode {
  id: string;
  person: Individual;
  /** Root is 0; ancestors are negative; descendants are positive. */
  generation: number;
  role: KinshipRole;
}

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
 * Relatives of `rootId`: ancestors above (FAMC links), descendants below
 * (FAM CHID links), siblings and spouses at their partner's generation.
 * Cycle-safe against malformed data; spouse's own parents are not included.
 * Node order is deterministic: root, ancestors, siblings, descendants, spouses.
 * A person who also has a partner in the diagram takes the "spouse" role, so
 * couples that are blood relatives of the root show as spouses; the root keeps
 * the "root" role.
 */
export function buildKinship(
  data: GedcomData,
  rootId: string,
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
    const existing = byId.get(id);
    if (existing) return existing;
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

  const root = addNode(rootId, 0, "root")!;

  // Ancestors upward via FAMC.
  const upQueue: string[] = [rootId];
  while (upQueue.length > 0) {
    const node = byId.get(upQueue.shift()!)!;
    const fam = data.families[node.person.familyAsChild];
    if (!fam) continue;
    for (const parentId of [fam.husbandId, fam.wifeId]) {
      // Skip already-visited ids: re-enqueuing them would loop forever on
      // pedigree collapse or a FAMC cycle (addNode returns existing nodes).
      if (!parentId || byId.has(parentId)) continue;
      const created = addNode(parentId, node.generation - 1, "ancestor");
      if (created && created !== node) upQueue.push(parentId);
    }
  }

  // Siblings: other children of the root's family as child.
  const rootFam = data.families[root.person.familyAsChild];
  if (rootFam) {
    for (const siblingId of rootFam.childIds) {
      if (siblingId !== rootId) addNode(siblingId, 0, "sibling");
    }
  }

  // Descendants downward via FAM CHID.
  const downQueue: string[] = [rootId];
  while (downQueue.length > 0) {
    const node = byId.get(downQueue.shift()!)!;
    for (const famId of node.person.familiesAsSpouse) {
      const fam = data.families[famId];
      if (!fam) continue;
      for (const childId of fam.childIds) {
        // Same guard as the upward walk: only enqueue newly created nodes.
        if (byId.has(childId)) continue;
        const created = addNode(childId, node.generation + 1, "descendant");
        if (created && created !== node) downQueue.push(childId);
      }
    }
  }

  // Spouses of every included person, at that person's generation. Index-based
  // so spouses added here are walked too (their partners get the spouse role).
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    for (const famId of node.person.familiesAsSpouse) {
      const fam = data.families[famId];
      if (!fam) continue;
      const partnerId =
        fam.husbandId === node.id ? fam.wifeId : fam.husbandId;
      if (!partnerId || partnerId === node.id) continue;
      if (!data.individuals[partnerId]) continue;
      const partner = byId.get(partnerId);
      if (partner) {
        // Spouse wins over blood-line roles; the root keeps its role.
        if (partner.role !== "root") partner.role = "spouse";
      } else {
        addNode(partnerId, node.generation, "spouse");
      }
      addEdge(node.id, partnerId, "spouse");
    }
  }

  // Parent edges: from an included child to each included parent. A shared
  // ancestor (pedigree collapse) keeps one incoming edge per path.
  for (const node of nodes) {
    const childFam = data.families[node.person.familyAsChild];
    if (childFam) {
      for (const parentId of [childFam.husbandId, childFam.wifeId]) {
        if (parentId && byId.has(parentId)) addEdge(node.id, parentId, "parent");
      }
    }
    for (const famId of node.person.familiesAsSpouse) {
      const fam = data.families[famId];
      if (!fam) continue;
      for (const childId of fam.childIds) {
        if (byId.has(childId)) addEdge(childId, node.id, "parent");
      }
    }
  }

  return { nodes, edges };
}