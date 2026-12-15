import { describe, expect, it } from "vitest";
import type { Family, GedcomData, Individual } from "../gedcom";
import { parseGedcom } from "../gedcom";
import { demoGed } from "../demo";
import { buildKinship, type KinshipEdge, type KinshipNode } from "./kinship";
import {
  COL_W,
  GAP_X,
  NODE_H,
  NODE_W,
  ROW_H,
  EDGE_CORNER_R,
  busEdgeSegments,
  cornerRadius,
  countEdgeCrossings,
  familyBusPlan,
  layout,
  pyramidFamilyLayout,
  pyramidLayout,
  roundedPath,
  segmentIntersectsRect,
  SPOUSE_OVERLAP_SKIP,
  spouseLinkHidden,
  spouseLinkRoute,
  type PositionedNode,
} from "./layout";

function person(id: string, extra: Partial<Individual> = {}): Individual {
  return {
    id,
    name: id,
    sex: "U",
    birthPlace: "",
    birthDate: "",
    deathPlace: "",
    deathDate: "",
    familyAsChild: "",
    familiesAsSpouse: [],
    ...extra,
  };
}

function family(id: string, extra: Partial<Family> = {}): Family {
  return { id, husbandId: "", wifeId: "", childIds: [], ...extra };
}

function makeData(
  individuals: Individual[],
  families: Family[],
): GedcomData {
  return {
    individuals: Object.fromEntries(individuals.map((p) => [p.id, p])),
    families: Object.fromEntries(families.map((f) => [f.id, f])),
  };
}

function overlaps(a: PositionedNode, b: PositionedNode): boolean {
  return (
    a.x < b.x + NODE_W &&
    b.x < a.x + NODE_W &&
    a.y < b.y + NODE_H &&
    b.y < a.y + NODE_H
  );
}

function assertNoOverlaps(positioned: PositionedNode[]): void {
  for (let i = 0; i < positioned.length; i++) {
    for (let j = i + 1; j < positioned.length; j++) {
      expect(overlaps(positioned[i], positioned[j])).toBe(false);
    }
  }
}

// Root R with spouse S, two children (each with spouse and one child), and
// the root's parents — a multi-generation sample with several couples.
function sampleData(): GedcomData {
  return makeData(
    [
      person("R", { familyAsChild: "FAM_P", familiesAsSpouse: ["FAM_R"] }),
      person("S", { familiesAsSpouse: ["FAM_R"] }),
      person("C1", { familyAsChild: "FAM_R", familiesAsSpouse: ["FAM_C1"] }),
      person("C1S", { familiesAsSpouse: ["FAM_C1"] }),
      person("C2", { familyAsChild: "FAM_R", familiesAsSpouse: ["FAM_C2"] }),
      person("G1", { familyAsChild: "FAM_C1" }),
      person("G2", { familyAsChild: "FAM_C2" }),
      person("P1", { familiesAsSpouse: ["FAM_P"] }),
      person("P2", { familiesAsSpouse: ["FAM_P"] }),
    ],
    [
      family("FAM_P", { husbandId: "P1", wifeId: "P2", childIds: ["R"] }),
      family("FAM_R", { husbandId: "R", wifeId: "S", childIds: ["C1", "C2"] }),
      family("FAM_C1", { husbandId: "C1", wifeId: "C1S", childIds: ["G1"] }),
      family("FAM_C2", { husbandId: "C2", childIds: ["G2"] }),
    ],
  );
}

// Root's parents are first cousins sharing the grandparent pair GP1/GP2.
function cousinParentsData(): GedcomData {
  return makeData(
    [
      person("R", { familyAsChild: "FAM_ROOT" }),
      person("F", { familyAsChild: "FAM_A", familiesAsSpouse: ["FAM_ROOT"] }),
      person("M", { familyAsChild: "FAM_B", familiesAsSpouse: ["FAM_ROOT"] }),
      person("A1", { familyAsChild: "FAM_GP" }),
      person("A2", { familyAsChild: "FAM_GP" }),
      person("GP1", { familiesAsSpouse: ["FAM_GP"] }),
      person("GP2", { familiesAsSpouse: ["FAM_GP"] }),
    ],
    [
      family("FAM_ROOT", { husbandId: "F", wifeId: "M", childIds: ["R"] }),
      family("FAM_A", { husbandId: "A1", childIds: ["F"] }),
      family("FAM_B", { husbandId: "A2", childIds: ["M"] }),
      family("FAM_GP", { husbandId: "GP1", wifeId: "GP2", childIds: ["A1", "A2"] }),
    ],
  );
}

describe("layout", () => {
  it("places no overlapping nodes on a sample diagram", () => {
    const { nodes, edges } = buildKinship(sampleData(), "R");
    assertNoOverlaps(layout(nodes, edges));
  });

  it("keeps spouses on the same row, adjacent", () => {
    const { nodes, edges } = buildKinship(sampleData(), "R");
    const positioned = layout(nodes, edges);
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    for (const [a, b] of [
      ["R", "S"],
      ["C1", "C1S"],
      ["P1", "P2"],
    ] as const) {
      const pa = byId.get(a)!;
      const pb = byId.get(b)!;
      expect(pa.y).toBe(pb.y);
      expect(Math.abs(pa.x - pb.x)).toBe(COL_W);
    }
  });

  it("is deterministic for the same input", () => {
    const { nodes, edges } = buildKinship(sampleData(), "R");
    expect(layout(nodes, edges)).toEqual(layout(nodes, edges));
  });

  it("puts one generation per row", () => {
    const { nodes, edges } = buildKinship(sampleData(), "R");
    const positioned = layout(nodes, edges);
    const rows = new Map<number, Set<number>>();
    for (const p of positioned) {
      const ys = rows.get(p.node.generation) ?? new Set();
      ys.add(p.y);
      rows.set(p.node.generation, ys);
    }
    for (const ys of rows.values()) expect(ys.size).toBe(1);
    // Distinct generations sit on distinct rows.
    const allYs = new Set(positioned.map((p) => p.y));
    expect(allYs.size).toBe(rows.size);
  });

  it("centers a shared ancestor between the two cousin-parents", () => {
    const { nodes, edges } = buildKinship(cousinParentsData(), "R");
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    const center = (id: string) => byId.get(id)!.x + NODE_W / 2;
    // The GP couple straddles the midpoint of the cousin parents F and M.
    const gpMid = (center("GP1") + center("GP2")) / 2;
    const fmMid = (center("F") + center("M")) / 2;
    expect(gpMid).toBeCloseTo(fmMid, 6);
    // And sits above them.
    expect(byId.get("GP1")!.y).toBeLessThan(byId.get("F")!.y);
  });
});

// Root R with two partners S1 and S2, no children.
function twoPartnersData(): GedcomData {
  return makeData(
    [
      person("R", { familiesAsSpouse: ["FAM_R1", "FAM_R2"] }),
      person("S1", { familiesAsSpouse: ["FAM_R1"] }),
      person("S2", { familiesAsSpouse: ["FAM_R2"] }),
    ],
    [
      family("FAM_R1", { husbandId: "R", wifeId: "S1" }),
      family("FAM_R2", { husbandId: "R", wifeId: "S2" }),
    ],
  );
}

// Root R with partners S1 and S2; C1 is the child of R+S1, C2 of R+S2.
function twoPartnerFamiliesData(): GedcomData {
  return makeData(
    [
      person("R", { familiesAsSpouse: ["FAM_R1", "FAM_R2"] }),
      person("S1", { familiesAsSpouse: ["FAM_R1"] }),
      person("S2", { familiesAsSpouse: ["FAM_R2"] }),
      person("C1", { familyAsChild: "FAM_R1" }),
      person("C2", { familyAsChild: "FAM_R2" }),
    ],
    [
      family("FAM_R1", { husbandId: "R", wifeId: "S1", childIds: ["C1"] }),
      family("FAM_R2", { husbandId: "R", wifeId: "S2", childIds: ["C2"] }),
    ],
  );
}

// Root R with three partners S1, S2, S3.
function threePartnersData(): GedcomData {
  return makeData(
    [
      person("R", {
        familiesAsSpouse: ["FAM_R1", "FAM_R2", "FAM_R3"],
      }),
      person("S1", { familiesAsSpouse: ["FAM_R1"] }),
      person("S2", { familiesAsSpouse: ["FAM_R2"] }),
      person("S3", { familiesAsSpouse: ["FAM_R3"] }),
    ],
    [
      family("FAM_R1", { husbandId: "R", wifeId: "S1" }),
      family("FAM_R2", { husbandId: "R", wifeId: "S2" }),
      family("FAM_R3", { husbandId: "R", wifeId: "S3" }),
    ],
  );
}

describe("multi-partner layout", () => {
  it("places both partners of the root adjacent, with no overlaps", () => {
    const { nodes, edges } = buildKinship(twoPartnersData(), "R");
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    const pr = byId.get("R")!;
    const ps1 = byId.get("S1")!;
    const ps2 = byId.get("S2")!;
    // All on one row, each partner directly beside the root.
    expect(ps1.y).toBe(pr.y);
    expect(ps2.y).toBe(pr.y);
    expect(Math.abs(ps1.x - pr.x)).toBe(COL_W);
    expect(Math.abs(ps2.x - pr.x)).toBe(COL_W);
    // Partners sit either side of the hub in spouse-edge order.
    expect(ps1.x).toBeLessThan(pr.x);
    expect(pr.x).toBeLessThan(ps2.x);
    // Both spouse edges survive into the diagram.
    const spouseEdges = edges.filter(
      (e) => e.kind === "spouse" && (e.from === "R" || e.to === "R"),
    );
    expect(spouseEdges).toHaveLength(2);
  });

  it("places children under the couple they belong to", () => {
    const { nodes, edges } = buildKinship(twoPartnerFamiliesData(), "R");
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    const center = (id: string) => byId.get(id)!.x + NODE_W / 2;
    // Children sit one row below the partners.
    expect(byId.get("C1")!.y).toBe(byId.get("R")!.y + ROW_H);
    expect(byId.get("C2")!.y).toBe(byId.get("R")!.y + ROW_H);
    // C1 (child of R+S1) is centered under that couple, C2 under R+S2.
    expect(center("C1")).toBe((center("S1") + center("R")) / 2);
    expect(center("C2")).toBe((center("R") + center("S2")) / 2);
    expect(edges.filter((e) => e.kind === "spouse")).toHaveLength(2);
  });

  it("handles three partners without overlaps and deterministically", () => {
    const { nodes, edges } = buildKinship(threePartnersData(), "R");
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    expect(positioned).toEqual(layout(nodes, edges));
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    // Every partner shares the root's row and sits beside the partner block.
    for (const id of ["S1", "S2", "S3"]) {
      expect(byId.get(id)!.y).toBe(byId.get("R")!.y);
    }
    expect(edges.filter((e) => e.kind === "spouse")).toHaveLength(3);
  });
});

// Regression for M1: when a hub's best partner was already placed in an
// earlier unit, the hub must not pull that partner back in. Row order
// H2, P, Q, H with spouse edges H2-P, H2-Q, P-H: unit [P, H2, Q] forms
// first; H's unit must skip the used P instead of re-placing it.
function usedPartnerData(): { nodes: KinshipNode[]; edges: KinshipEdge[] } {
  const ids = ["H2", "P", "Q", "H"];
  const nodes: KinshipNode[] = ids.map((id) => ({
    id,
    person: person(id),
    generation: 0,
    role: "spouse",
  }));
  const spouse = (from: string, to: string): KinshipEdge => ({
    from,
    to,
    kind: "spouse",
  });
  const edges: KinshipEdge[] = [
    spouse("H2", "P"),
    spouse("H2", "Q"),
    spouse("P", "H"),
  ];
  return { nodes, edges };
}

describe("multi-partner layout regressions", () => {
  it("does not re-place a partner already placed in an earlier unit", () => {
    const { nodes, edges } = usedPartnerData();
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    // First unit [P, H2, Q] stays intact at the row start: H2 is the hub
    // between P and Q. A re-placement of P would move H2 right of Q.
    expect(byId.get("P")!.x).toBe(0);
    expect(byId.get("H2")!.x).toBe(COL_W);
    expect(byId.get("Q")!.x).toBe(2 * COL_W);
    // H2-P and H2-Q spouse edges are one column apart, not stretched.
    expect(Math.abs(byId.get("H2")!.x - byId.get("P")!.x)).toBe(COL_W);
    expect(Math.abs(byId.get("H2")!.x - byId.get("Q")!.x)).toBe(COL_W);
    // Each node sits exactly once: distinct slots, contiguous from the
    // row start (a re-placed member would leave a hole and shift others).
    const xs = positioned.map((p) => p.x).sort((a, b) => a - b);
    expect(new Set(xs).size).toBe(xs.length);
    xs.forEach((x, i) => expect(x).toBe(i * COL_W));
  });
});

// Regression: re-centering a spouse unit over its children can shift it into
// a packed row neighbor. Couple P1+P2 packs left of a lone Q; children R and
// S both anchor under the couple and get pushed apart by overlap resolution,
// so re-centering the couple over their average center shifts it right into
// Q. The final resolveOverlaps pass must push Q clear again.
function recenterOverlapData(): { nodes: KinshipNode[]; edges: KinshipEdge[] } {
  const mk = (id: string, generation: number): KinshipNode => ({
    id,
    person: person(id),
    generation,
    role: "spouse",
  });
  const nodes = [mk("P1", 0), mk("P2", 0), mk("Q", 0), mk("R", 1), mk("S", 1)];
  const edges: KinshipEdge[] = [
    { from: "P1", to: "P2", kind: "spouse" },
    { from: "R", to: "P1", kind: "parent" },
    { from: "R", to: "P2", kind: "parent" },
    { from: "S", to: "P1", kind: "parent" },
    { from: "S", to: "P2", kind: "parent" },
  ];
  return { nodes, edges };
}

describe("re-centering regressions", () => {
  it("leaves no overlaps after re-centering shifts a unit into a packed neighbor", () => {
    const { nodes, edges } = recenterOverlapData();
    const positioned = layout(nodes, edges);
    // Deterministic output for the same input.
    expect(positioned).toEqual(layout(nodes, edges));
    assertNoOverlaps(positioned);
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    const center = (id: string) => byId.get(id)!.x + NODE_W / 2;
    // The couple really re-centered over the average of R and S's centers;
    // without re-centering it would sit at the anchor midpoint (x=212).
    expect((center("P1") + center("P2")) / 2).toBe(
      (center("R") + center("S")) / 2,
    );
    // That shift overlapped packed neighbor Q, so the final resolve pass
    // pushed Q clear: Q sits exactly one gap right of the couple.
    expect(byId.get("Q")!.x).toBe(byId.get("P2")!.x + NODE_W + GAP_X);
  });
});

describe("pyramidLayout", () => {
  // Full three-generation pedigree: root R, parents Fat/Mot, and all four
  // grandparents. Pyramid rows must be 1, 2, 4, centred, root at the bottom.
  function threeGenData(): GedcomData {
    return makeData(
      [
        person("R", { familyAsChild: "F_R" }),
        person("Fat", { familyAsChild: "F_P", familiesAsSpouse: ["F_P"] }),
        person("Mot", { familyAsChild: "F_M", familiesAsSpouse: ["F_M"] }),
        person("Pf", { familiesAsSpouse: ["F_P"] }),
        person("Pm", { familiesAsSpouse: ["F_P"] }),
        person("Mf", { familiesAsSpouse: ["F_M"] }),
        person("Mm", { familiesAsSpouse: ["F_M"] }),
      ],
      [
        family("F_R", { husbandId: "Fat", wifeId: "Mot", childIds: ["R"] }),
        family("F_P", { husbandId: "Pf", wifeId: "Pm", childIds: ["Fat"] }),
        family("F_M", { husbandId: "Mf", wifeId: "Mm", childIds: ["Mot"] }),
      ],
    );
  }

  it("gives rows of 1, 2, 4 with correct centring and slot order", () => {
    const data = threeGenData();
    const { nodes, edges } = buildKinship(data, "R");
    const positioned = pyramidLayout(data, nodes, edges);
    expect(positioned).toHaveLength(7);
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    // Root at the bottom row (y = 0), centred at x = 0.
    expect(byId.get("R")!.y).toBe(0);
    expect(byId.get("R")!.x).toBe(0);
    // Parents one row above, two people centred on the root.
    expect(byId.get("Fat")!.y).toBe(-ROW_H);
    expect(byId.get("Mot")!.y).toBe(-ROW_H);
    expect(byId.get("Fat")!.x).toBe(-COL_W / 2);
    expect(byId.get("Mot")!.x).toBe(COL_W / 2);
    // Grandparents two rows above: four people, slot order Pf, Pm, Mf, Mm,
    // centred on the root's column.
    expect(byId.get("Pf")!.y).toBe(-2 * ROW_H);
    const gpXs = ["Pf", "Pm", "Mf", "Mm"].map((id) => byId.get(id)!.x);
    expect(gpXs).toEqual([
      -1.5 * COL_W,
      -0.5 * COL_W,
      0.5 * COL_W,
      1.5 * COL_W,
    ]);
    // One row per generation, no overlaps.
    assertNoOverlaps(positioned);
  });

  it("leaves a gap when a parent is missing", () => {
    // R's FAMC lists only the husband: the mother is absent.
    const data = makeData(
      [
        person("R", { familyAsChild: "F_R" }),
        person("Fat", { familyAsChild: "F_P" }),
        person("Pf", {}),
        person("Pm", {}),
      ],
      [
        family("F_R", { husbandId: "Fat", childIds: ["R"] }),
        family("F_P", { husbandId: "Pf", wifeId: "Pm", childIds: ["Fat"] }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "R");
    const positioned = pyramidLayout(data, nodes, edges);
    const ids = positioned.map((p) => p.node.id).sort();
    expect(ids).toEqual(["Fat", "Pf", "Pm", "R"]);
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    // The mother's slot is simply absent; the father's row centres the one
    // present parent, and the grandparents keep their slot order above.
    expect(byId.get("Fat")!.x).toBe(0);
    expect(byId.get("Pf")!.x).toBe(-COL_W / 2);
    expect(byId.get("Pm")!.x).toBe(COL_W / 2);
    expect(byId.get("Pf")!.y).toBeLessThan(byId.get("Fat")!.y);
  });

  it("dedupes a pedigree collapse to the first slot", () => {
    // Cousin parents F and M share the grandparent pair GP1/GP2: the second
    // path to them must not duplicate the nodes.
    const data = cousinParentsData();
    const { nodes, edges } = buildKinship(data, "R");
    const positioned = pyramidLayout(data, nodes, edges);
    const ids = positioned.map((p) => p.node.id);
    expect(new Set(ids).size).toBe(ids.length);
    // R, F, M, A1, A2 and the shared GP couple — seven, each once.
    expect(ids.sort()).toEqual(["A1", "A2", "F", "GP1", "GP2", "M", "R"]);
    const gpRow = positioned.filter((p) => p.node.generation === -3);
    expect(gpRow).toHaveLength(2);
  });

  it("excludes descendants, spouses and relatives", () => {
    const data = makeData(
      [
        person("R", {
          familyAsChild: "F_R",
          familiesAsSpouse: ["F_S"],
        }),
        person("S", { familiesAsSpouse: ["F_S"] }),
        person("C", { familyAsChild: "F_S" }),
        person("Fat", { familyAsChild: "F_P" }),
      ],
      [
        family("F_R", { husbandId: "Fat", childIds: [] }),
        family("F_S", { husbandId: "R", wifeId: "S", childIds: ["C"] }),
        family("F_P", { childIds: ["Fat"] }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "R");
    const positioned = pyramidLayout(data, nodes, edges);
    const ids = positioned.map((p) => p.node.id).sort();
    // Only the root and the one existing ancestor; spouse S, child C and
    // the empty FAMC family's missing parents stay out.
    expect(ids).toEqual(["Fat", "R"]);
  });
});

describe("countEdgeCrossings", () => {
  // Two parent-child segments that form an X cross exactly once; a node
  // below its own parent does not. Positions are plain {x, y} rects.
  const pos = (x: number, y: number) => ({ x, y });

  it("counts one crossing for an X of two parent-child segments", () => {
    // P1 (left) is the parent of C1 (right); P2 (right) the parent of C2
    // (left): the two segments cross in the middle.
    const positions = new Map([
      ["P1", pos(0, 0)],
      ["P2", pos(COL_W, 0)],
      ["C1", pos(COL_W, ROW_H)],
      ["C2", pos(0, ROW_H)],
    ]);
    const edges: KinshipEdge[] = [
      { from: "C1", to: "P1", kind: "parent" },
      { from: "C2", to: "P2", kind: "parent" },
    ];
    expect(countEdgeCrossings(positions, edges)).toBe(1);
  });

  it("counts zero for parallel segments and ignores spouse edges", () => {
    const positions = new Map([
      ["P1", pos(0, 0)],
      ["P2", pos(COL_W, 0)],
      ["C1", pos(0, ROW_H)],
      ["C2", pos(COL_W, ROW_H)],
    ]);
    const edges: KinshipEdge[] = [
      { from: "C1", to: "P1", kind: "parent" },
      { from: "C2", to: "P2", kind: "parent" },
      { from: "P1", to: "P2", kind: "spouse" },
    ];
    expect(countEdgeCrossings(positions, edges)).toBe(0);
  });
});

describe("family-group crossing budget", () => {
  // cousinParentsData: GP couple (GP1/GP2) above cousin-parents F/M. Both
  // grandparents connect to both cousin-parents, so the four GP->parent
  // segments contain exactly one X (A1->GP2 crossing A2->GP1); every other
  // segment is vertical or fans from a shared endpoint. Hand-computed
  // expected: 1. The two-pass layout must stay at or below that budget.
  it("lays out the cousin sample within its hand-computed crossing budget", () => {
    const { nodes, edges } = buildKinship(cousinParentsData(), "R");
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    const positions = new Map(
      positioned.map((p) => [p.node.id, { x: p.x, y: p.y }]),
    );
    expect(countEdgeCrossings(positions, edges)).toBeLessThanOrEqual(1);
  });
});

describe("pyramidFamilyLayout", () => {
  // Root R with parents Fat/Mot, all four grandparents, spouse S and child C.
  function familyData(): GedcomData {
    return makeData(
      [
        person("R", {
          familyAsChild: "F_R",
          familiesAsSpouse: ["F_S"],
        }),
        person("Fat", { familyAsChild: "F_P", familiesAsSpouse: ["F_P"] }),
        person("Mot", { familyAsChild: "F_M", familiesAsSpouse: ["F_M"] }),
        person("Pf", { familiesAsSpouse: ["F_P"] }),
        person("Pm", { familiesAsSpouse: ["F_P"] }),
        person("Mf", { familiesAsSpouse: ["F_M"] }),
        person("Mm", { familiesAsSpouse: ["F_M"] }),
        person("S", { familiesAsSpouse: ["F_S"] }),
        person("C", { familyAsChild: "F_S" }),
      ],
      [
        family("F_R", { husbandId: "Fat", wifeId: "Mot", childIds: ["R"] }),
        family("F_P", { husbandId: "Pf", wifeId: "Pm", childIds: ["Fat"] }),
        family("F_M", { husbandId: "Mf", wifeId: "Mm", childIds: ["Mot"] }),
        family("F_S", { husbandId: "R", wifeId: "S", childIds: ["C"] }),
      ],
    );
  }

  it("places the root and the family block below the ancestor rows", () => {
    const data = familyData();
    const { nodes, edges } = buildKinship(data, "R");
    const positioned = pyramidFamilyLayout(data, nodes, edges);
    // Everyone is placed exactly once.
    expect(positioned.map((p) => p.node.id).sort()).toEqual(
      nodes.map((n) => n.id).sort(),
    );
    assertNoOverlaps(positioned);
    expect(positioned).toEqual(pyramidFamilyLayout(data, nodes, edges));
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    // The ancestors keep their ahnentafel rows, root excluded.
    expect(byId.get("Fat")!.y).toBeLessThan(byId.get("R")!.y);
    expect(byId.get("Pf")!.y).toBeLessThan(byId.get("Fat")!.y);
    // The root sits below the deepest ancestor row, with the family block
    // around it: the whole block clears the ancestor rows.
    const deepestAncestorY = Math.max(
      ...nodes
        .filter((n) => n.role === "ancestor")
        .map((n) => byId.get(n.id)!.y),
    );
    expect(byId.get("R")!.y).toBeGreaterThan(deepestAncestorY);
    for (const id of ["S", "C"]) {
      expect(byId.get(id)!.y).toBeGreaterThan(deepestAncestorY);
    }
  });

  it("keeps the block unshifted when the root has no ancestors", () => {
    const data = makeData(
      [
        person("R", { familiesAsSpouse: ["F_S"] }),
        person("S", { familiesAsSpouse: ["F_S"] }),
      ],
      [family("F_S", { husbandId: "R", wifeId: "S" })],
    );
    const { nodes, edges } = buildKinship(data, "R");
    const positioned = pyramidFamilyLayout(data, nodes, edges);
    // No ancestor rows: the layout block stands at its natural position.
    expect(positioned).toEqual(layout(nodes, edges));
  });
});

describe("familyBusPlan", () => {
  const mk = (id: string, generation: number): KinshipNode => ({
    id,
    person: person(id),
    generation,
    role: "spouse",
  });

  it("routes a couple's children through one bus with two drops", () => {
    const nodes = [mk("A", 0), mk("B", 0), mk("C1", 1), mk("C2", 1)];
    const edges: KinshipEdge[] = [
      { from: "A", to: "B", kind: "spouse" },
      { from: "C1", to: "A", kind: "parent" },
      { from: "C1", to: "B", kind: "parent" },
      { from: "C2", to: "A", kind: "parent" },
      { from: "C2", to: "B", kind: "parent" },
    ];
    const positioned = layout(nodes, edges);
    const posOf = new Map(positioned.map((p) => [p.node.id, p]));
    const plan = familyBusPlan(positioned, edges);
    expect(plan.direct).toEqual([]);
    expect(plan.buses).toHaveLength(1);
    const bus = plan.buses[0];
    const a = posOf.get("A")!;
    const b = posOf.get("B")!;
    const c1 = posOf.get("C1")!;
    const c2 = posOf.get("C2")!;
    // Stub from the couple's midpoint down from the parents' row bottom.
    expect(bus.stubX).toBe((a.x + b.x) / 2 + NODE_W / 2);
    expect(bus.stubY).toBe(a.y + NODE_H);
    // Bus at the vertical midpoint between rows, spanning the child centers.
    expect(bus.busY).toBe((a.y + NODE_H + c1.y) / 2);
    expect(bus.busMinX).toBe(Math.min(c1.x, c2.x) + NODE_W / 2);
    expect(bus.busMaxX).toBe(Math.max(c1.x, c2.x) + NODE_W / 2);
    // One drop to each child's top center.
    expect(bus.drops).toEqual([
      { x: c1.x + NODE_W / 2, toY: c1.y },
      { x: c2.x + NODE_W / 2, toY: c2.y },
    ]);
  });

  it("gives an aligned single-parent child a direct line", () => {
    const nodes = [mk("P", 0), mk("K", 1)];
    const edges: KinshipEdge[] = [{ from: "K", to: "P", kind: "parent" }];
    const positioned = layout(nodes, edges);
    const posOf = new Map(positioned.map((p) => [p.node.id, p]));
    const plan = familyBusPlan(positioned, edges);
    expect(plan.buses).toEqual([]);
    expect(plan.direct).toEqual([
      {
        x: posOf.get("K")!.x + NODE_W / 2,
        fromY: posOf.get("P")!.y + NODE_H,
        toY: posOf.get("K")!.y,
      },
    ]);
  });

  it("bus-routes an unaligned single-parent child at the parent's x", () => {
    // S marries C in generation 1; S has placed parents, C has only P.
    // The layout anchors the unit under S's parents, so C is not aligned
    // under P and must route via a bus at P's x.
    const nodes = [
      mk("SP1", 0),
      mk("SP2", 0),
      mk("P", 0),
      mk("S", 1),
      mk("C", 1),
    ];
    const edges: KinshipEdge[] = [
      { from: "S", to: "SP1", kind: "parent" },
      { from: "S", to: "SP2", kind: "parent" },
      { from: "C", to: "P", kind: "parent" },
      { from: "S", to: "C", kind: "spouse" },
    ];
    const positioned = layout(nodes, edges);
    const posOf = new Map(positioned.map((p) => [p.node.id, p]));
    const plan = familyBusPlan(positioned, edges);
    expect(plan.direct).toEqual([]);
    // Two buses: S's own parents route to S, and unaligned C routes from P.
    expect(plan.buses).toHaveLength(2);
    const p = posOf.get("P")!;
    const c = posOf.get("C")!;
    const bus = plan.buses.find(
      (b) => b.stubX === p.x + NODE_W / 2 && b.drops.length === 1,
    )!;
    const pc = p.x + NODE_W / 2;
    const cc = c.x + NODE_W / 2;
    expect(pc).not.toBe(cc);
    expect(bus.stubX).toBe(pc);
    expect(bus.stubY).toBe(p.y + NODE_H);
    expect(bus.busMinX).toBe(Math.min(pc, cc));
    expect(bus.busMaxX).toBe(Math.max(pc, cc));
    expect(bus.drops).toEqual([{ x: cc, toY: c.y }]);
  });

  it("keeps two same-gap buses with disjoint spans at the mid-row height", () => {
    // Two unrelated couples in generation 0, one child each in generation 1:
    // both buses sit in the same row gap, but their spans are disjoint, so
    // the greedy stagger must not move either one.
    const nodes = [
      mk("A", 0),
      mk("B", 0),
      mk("C", 0),
      mk("D", 0),
      mk("E", 1),
      mk("F", 1),
    ];
    const edges: KinshipEdge[] = [
      { from: "A", to: "B", kind: "spouse" },
      { from: "C", to: "D", kind: "spouse" },
      { from: "E", to: "A", kind: "parent" },
      { from: "E", to: "B", kind: "parent" },
      { from: "F", to: "C", kind: "parent" },
      { from: "F", to: "D", kind: "parent" },
    ];
    const positioned = layout(nodes, edges);
    const plan = familyBusPlan(positioned, edges);
    expect(plan.buses).toHaveLength(2);
    const [left, right] = [...plan.buses].sort(
      (a, b) => a.busMinX - b.busMinX,
    );
    expect(left.busMaxX).toBeLessThan(right.busMinX);
    expect(left.busY).toBe(right.busY);
    for (const bus of plan.buses) {
      const childTopY = Math.min(...bus.drops.map((d) => d.toY));
      expect(bus.busY).toBeGreaterThan(bus.stubY);
      expect(bus.busY).toBeLessThan(childTopY);
    }
  });

  it("greedy stagger separates overlapping same-gap buses in the demo tree", () => {
    // At root I6 three families route children through buses in the same
    // row gap with pairwise-overlapping spans; the greedy offsets must keep
    // any two x-overlapping buses at different heights, and every bus must
    // stay strictly inside its row gap.
    const data = parseGedcom(demoGed);
    const { nodes, edges } = buildKinship(data, "I6");
    const positioned = layout(nodes, edges);
    const plan = familyBusPlan(positioned, edges);
    expect(plan.buses.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < plan.buses.length; i++) {
      for (let j = i + 1; j < plan.buses.length; j++) {
        const a = plan.buses[i];
        const b = plan.buses[j];
        const overlapsX = a.busMinX < b.busMaxX && b.busMinX < a.busMaxX;
        if (overlapsX) expect(a.busY).not.toBe(b.busY);
      }
    }
    for (const bus of plan.buses) {
      const childTopY = Math.min(...bus.drops.map((d) => d.toY));
      expect(bus.busY).toBeGreaterThan(bus.stubY);
      expect(bus.busY).toBeLessThan(childTopY);
    }
  });

  it("keeps the bus strictly between the bounds on a zero-gap clamp", () => {
    // P is alone in its row, child C is unaligned below it; drag C's row
    // up so its top lands exactly on the parent's bottom edge — a
    // zero-width row gap. The clamp must still land strictly between
    // stubY and childTop.
    const nodes = [mk("P", 0), mk("K", 0), mk("C", 1)];
    const edges: KinshipEdge[] = [
      { from: "C", to: "P", kind: "parent" },
      { from: "P", to: "K", kind: "spouse" },
    ];
    const positioned = layout(nodes, edges);
    const p = positioned.find((x) => x.node.id === "P")!;
    const k = positioned.find((x) => x.node.id === "K")!;
    // P and K are adjacent with one GAP_X between the boxes.
    expect(p.x + NODE_W + GAP_X).toBe(k.x);
    // Drag C sideways off P's column (so it is not a direct line) and up
    // so its top lands inside the parents' box span: the stagger finds no
    // in-gap offset and the clamp takes over.
    const plan = familyBusPlan(
      positioned.map((x) =>
        x.node.id === "C"
          ? { ...x, y: p.y + NODE_H / 2, x: p.x - 2 * COL_W }
          : x,
      ),
      edges,
    );
    expect(plan.direct).toEqual([]);
    expect(plan.buses).toHaveLength(1);
    const bus = plan.buses[0];
    expect(bus.stubY).toBe(p.y + NODE_H);
    // The clamp keeps the bus strictly between its bounds even with the
    // gap degenerate.
    const childTop = Math.min(...bus.drops.map((d) => d.toY));
    expect(bus.busY).toBeGreaterThan(Math.min(bus.stubY, childTop));
    expect(bus.busY).toBeLessThan(Math.max(bus.stubY, childTop));
  });

  it("leaves childless couples unrouted", () => {
    const nodes = [mk("D", 0), mk("E", 0)];
    const edges: KinshipEdge[] = [{ from: "D", to: "E", kind: "spouse" }];
    const positioned = layout(nodes, edges);
    const plan = familyBusPlan(positioned, edges);
    expect(plan.direct).toEqual([]);
    expect(plan.buses).toEqual([]);
  });
});

describe("roundedPath", () => {
  it("preserves the endpoints exactly", () => {
    const d = roundedPath(
      [
        { x: 10, y: 20 },
        { x: 10, y: 60 },
        { x: 90, y: 60 },
      ],
      EDGE_CORNER_R,
    );
    expect(d.startsWith("M 10 20")).toBe(true);
    expect(d.endsWith("L 90 60")).toBe(true);
  });

  it("replaces one interior corner with exactly one curve", () => {
    const d = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
        { x: 100, y: 100 },
      ],
      EDGE_CORNER_R,
    );
    expect(d.match(/Q/g)).toHaveLength(1);
    // The curve leaves the corner 8px short on both segments.
    expect(d).toContain("L 0 92 Q 0 100 8 100");
  });

  it("clamps the radius to half of a short segment", () => {
    // 5px incoming segment with radius 8 clamps to 2.5.
    const d = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 10 },
      ],
      8,
    );
    expect(d.match(/Q/g)).toHaveLength(1);
    expect(d).toContain("L 2.5 0 Q 5 0 5 2.5");
  });

  it("keeps collinear points as a plain polyline", () => {
    const d = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 10, y: 0 },
      ],
      EDGE_CORNER_R,
    );
    expect(d).toBe("M 0 0 L 5 0 L 10 0");
    expect(d).not.toContain("Q");
  });
});


describe("segmentIntersectsRect", () => {
  // Rect spans [100, 300] x [50, 130].
  const rect = { x: 100, y: 50, width: 200, height: 80 };

  it("detects a segment crossing the middle", () => {
    expect(segmentIntersectsRect(0, 90, 400, 90, rect)).toBe(true);
  });

  it("detects a diagonal clipping a corner", () => {
    expect(segmentIntersectsRect(0, 0, 400, 200, rect)).toBe(true);
  });

  it("detects a segment ending inside the rect", () => {
    expect(segmentIntersectsRect(0, 0, 150, 90, rect)).toBe(true);
  });

  it("misses a segment passing above the rect", () => {
    expect(segmentIntersectsRect(0, 20, 400, 20, rect)).toBe(false);
  });

  it("misses a segment stopping short of the rect", () => {
    expect(segmentIntersectsRect(0, 90, 50, 90, rect)).toBe(false);
  });

  it("does not count a single-point touch at a corner", () => {
    // Ends exactly at the top-left corner without entering the rect.
    expect(segmentIntersectsRect(0, 50, 100, 50, rect)).toBe(false);
    expect(segmentIntersectsRect(50, 50, 100, 50, rect)).toBe(false);
  });

  it("counts a segment lying along an edge", () => {
    expect(segmentIntersectsRect(100, 50, 300, 50, rect)).toBe(true);
  });
});

describe("spouseLinkRoute", () => {
  const placed = (
    id: string,
    x: number,
    y: number,
  ): PositionedNode => ({
    node: { id, person: person(id), generation: 0, role: "spouse" },
    x,
    y,
  });

  it("keeps the straight link when both spouses share a row", () => {
    const left = placed("A", 0, 0);
    const right = placed("B", 300, 0);
    const route = spouseLinkRoute(left, right, [
      left,
      right,
      placed("C", 600, 0),
    ]);
    expect(route.kind).toBe("straight");
    if (route.kind === "straight") {
      expect(route.from).toEqual({ x: NODE_W, y: NODE_H / 2 });
      expect(route.to).toEqual({ x: 300, y: NODE_H / 2 });
    }
  });

  it("routes an elbow with inner-edge risers when the rows differ", () => {
    // Different y, nothing in the way: the link is still never diagonal —
    // only same-row couples get a straight line.
    const left = placed("A", 0, 100);
    const right = placed("B", 300, 0);
    const route = spouseLinkRoute(left, right, [left, right]);
    expect(route.kind).toBe("elbow");
    if (route.kind !== "elbow") return;
    // The risers attach at the inner vertical edges (the sides facing the
    // partner: left box's right edge at x=200, right box's left edge at
    // x=300), so they fall in the gap between the couple; the run sits one
    // clearance below the lower box's bottom edge.
    expect(route.points).toEqual([
      { x: 200, y: 176 },
      { x: 200, y: 188 },
      { x: 300, y: 188 },
      { x: 300, y: 76 },
    ]);
  });

  it("drops the elbow run below a third box sitting under it", () => {
    // Left (0,100), right (500,0): the default run at y=188 would cut
    // through D at (250,160)-(450,236); the +40 band (run at y=216) still
    // cuts it, so the +68 band (run at y=244) is the first clean.
    const left = placed("A", 0, 100);
    const right = placed("B", 500, 0);
    const under = placed("D", 250, 160);
    const route = spouseLinkRoute(left, right, [left, right, under]);
    expect(route.kind).toBe("elbow");
    if (route.kind !== "elbow") return;
    expect(route.points).toEqual([
      { x: 200, y: 176 },
      { x: 200, y: 244 },
      { x: 500, y: 244 },
      { x: 500, y: 76 },
    ]);
  });

  it("takes the first clean clearance when an earlier one is blocked", () => {
    // +12 (run 188) cuts C (140–216); +40 (run 216) still cuts it; +68
    // (run 244) is the first clean height.
    const left = placed("A", 0, 100);
    const right = placed("B", 500, 0);
    const under = placed("C", 250, 140);
    const route = spouseLinkRoute(left, right, [left, right, under]);
    expect(route.kind).toBe("elbow");
    if (route.kind !== "elbow") return;
    expect(route.points).toEqual([
      { x: 200, y: 176 },
      { x: 200, y: 244 },
      { x: 500, y: 244 },
      { x: 500, y: 76 },
    ]);
  });

  it("routes above the upper box when every below band is blocked", () => {
    // Left (0,100), right (300,0) with C at (150,140)-(350,216): every
    // below band's run or riser cuts C, while the -12 band above the upper
    // box's top edge is clean.
    const left = placed("A", 0, 100);
    const right = placed("B", 300, 0);
    const blocker = placed("C", 150, 140);
    const route = spouseLinkRoute(left, right, [left, right, blocker]);
    expect(route.kind).toBe("elbow");
    if (route.kind !== "elbow") return;
    expect(route.points).toEqual([
      { x: 200, y: 100 },
      { x: 200, y: -12 },
      { x: 300, y: -12 },
      { x: 300, y: 0 },
    ]);
  });

  it("keeps the first band when no band is clean", () => {
    // C1 blocks every below band's run or riser; C2 blocks the above
    // bands' left riser. Every band scores one intersection, so the tie
    // keeps the first band (+12 below the lower box).
    const left = placed("A", 0, 100);
    const right = placed("B", 300, 0);
    const below = placed("C", 100, 150);
    const above = placed("D", 50, 20);
    const route = spouseLinkRoute(left, right, [left, right, below, above]);
    expect(route.kind).toBe("elbow");
    if (route.kind !== "elbow") return;
    expect(route.points).toEqual([
      { x: 200, y: 176 },
      { x: 200, y: 188 },
      { x: 300, y: 188 },
      { x: 300, y: 76 },
    ]);
  });

  it("routes an elbow below the lower box when a third box blocks", () => {
    // Left spouse dragged down; the straight side-to-side line would cut
    // through the middle box. Every band intersects C's box here (the
    // inner-edge risers pass it), and the tie keeps the first band: the
    // run one clearance below the lower box.
    const left = placed("A", 0, 100);
    const right = placed("B", 300, 0);
    const blocker = placed("C", 120, 40);
    const route = spouseLinkRoute(left, right, [left, right, blocker]);
    expect(route.kind).toBe("elbow");
    if (route.kind !== "elbow") return;
    expect(route.points).toEqual([
      { x: 200, y: 176 },
      { x: 200, y: 188 },
      { x: 300, y: 188 },
      { x: 300, y: 76 },
    ]);
  });

  it("excludes the endpoints' own boxes as obstacles", () => {
    // Different rows: the elbow is expected, but a box overlapping the
    // left box's own rect must not add intersections or shift the clearance.
    const left = placed("A", 0, 100);
    const right = placed("B", 300, 0);
    const own = placed("C", 0, 100); // Same rect as the left spouse.
    const plain = spouseLinkRoute(left, right, [left, right]);
    const withOwn = spouseLinkRoute(left, right, [left, right, own]);
    expect(plain.kind).toBe("elbow");
    expect(withOwn).toEqual(plain);
  });
});

describe("spouseLinkHidden", () => {
  const placed = (
    id: string,
    x: number,
    y: number,
  ): PositionedNode => ({
    node: { id, person: person(id), generation: 0, role: "spouse" },
    x,
    y,
  });

  // With the left box at x = 0: overlap = NODE_W - span, span = right.x.

  it("keeps the link when the boxes do not overlap", () => {
    // Layout default: one GAP_X between the boxes.
    expect(spouseLinkHidden(placed("A", 0, 0), placed("B", COL_W, 0))).toBe(
      false,
    );
  });

  it("keeps the link for a shallow overlap under the 40% limit", () => {
    // Span 150, overlap 50 = 33% of the span.
    expect(spouseLinkHidden(placed("A", 0, 0), placed("B", 150, 0))).toBe(
      false,
    );
  });

  it("hides the link past the 40% limit but not at it", () => {
    // Exactly 40% overlap (span 1000/7, overlap 400/7) keeps; deeper hides.
    expect(
      spouseLinkHidden(placed("A", 0, 0), placed("B", 1000 / 7, 0)),
    ).toBe(false);
    expect(spouseLinkHidden(placed("A", 0, 0), placed("B", 120, 0))).toBe(
      true, // overlap 80 = 67% of span 120
    );
  });

  it("hides the link when the boxes stack exactly", () => {
    expect(spouseLinkHidden(placed("A", 10, 0), placed("B", 10, 0))).toBe(
      true,
    );
  });

  it("uses the 0.4 fraction constant", () => {
    expect(SPOUSE_OVERLAP_SKIP).toBe(0.4);
  });
});

describe("busEdgeSegments", () => {
  const mk = (id: string, generation: number): KinshipNode => ({
    id,
    person: person(id),
    generation,
    role: "spouse",
  });

  // A couple with two children: one bus, two drops, stub mid-span.
  function coupleBus() {
    const nodes = [mk("A", 0), mk("B", 0), mk("C1", 1), mk("C2", 1)];
    const edges: KinshipEdge[] = [
      { from: "A", to: "B", kind: "spouse" },
      { from: "C1", to: "A", kind: "parent" },
      { from: "C1", to: "B", kind: "parent" },
      { from: "C2", to: "A", kind: "parent" },
      { from: "C2", to: "B", kind: "parent" },
    ];
    return familyBusPlan(layout(nodes, edges), edges).buses[0];
  }

  it("starts every drop curve exactly on the bus and ends the riser there", () => {
    const bus = coupleBus();
    const segments = busEdgeSegments(bus);
    const curves = segments.filter((s) => s.kind === "curve");
    const lines = segments.filter((s) => s.kind === "line");
    // One curve per drop; the stub is mid-span, so no stub curve.
    expect(curves).toHaveLength(2);
    for (const drop of bus.drops) {
      const curve = curves.find(
        (s) => s.kind === "curve" && s.points[1].x === drop.x,
      );
      expect(curve).toBeDefined();
      if (!curve || curve.kind !== "curve") continue;
      // The curve begins on the bus: no gap between riser and bus.
      expect(curve.points[0].y).toBe(bus.busY);
      expect(curve.points[1].y).toBe(bus.busY);
      // The rendered curve's quadratic ends exactly where the straight
      // riser starts: roundedPath's clamped radius, computed the same way.
      const outLen = Math.abs(drop.toY - bus.busY);
      const r = cornerRadius(EDGE_CORNER_R, outLen, EDGE_CORNER_R);
      const sign = drop.toY > bus.busY ? 1 : -1;
      const d = roundedPath(curve.points, EDGE_CORNER_R);
      expect(d).toContain(
        `Q ${drop.x} ${bus.busY} ${drop.x} ${bus.busY + sign * r}`,
      );
      const riser = lines.find(
        (s) =>
          s.kind === "line" &&
          s.x1 === drop.x &&
          s.x2 === drop.x &&
          Math.abs(s.y1 - (bus.busY + sign * r)) < 1e-9 &&
          s.y2 === drop.toY,
      );
      expect(riser).toBeDefined();
    }
  });

  it("keeps an inverted bus in the gap and ends every vertical at an edge or cap", () => {
    // A dragged child sits above its parent: stubY > child top, so the gap
    // inverts. The bus stays strictly inside the gap between the rows, the
    // stub attaches at the parent's top edge and the drop at the child's
    // bottom edge; no vertical dangles.
    const positioned: PositionedNode[] = [
      { node: mk("P", 2), x: 0, y: 200 },
      { node: mk("C", 0), x: 300, y: 0 },
    ];
    const edges: KinshipEdge[] = [{ from: "C", to: "P", kind: "parent" }];
    const bus = familyBusPlan(positioned, edges).buses[0];
    const segments = busEdgeSegments(bus);
    const childBottom = NODE_H; // child at y 0
    const parentTop = 200;
    // The bus stays strictly inside the gap between the two rows.
    expect(bus.busY).toBeGreaterThan(childBottom);
    expect(bus.busY).toBeLessThan(parentTop);

    const curves = segments.filter((s) => s.kind === "curve");
    // Both curves begin on the bus, and reach the facing box edges.
    for (const s of curves) {
      if (s.kind !== "curve") continue;
      expect(s.points[0].y).toBe(bus.busY);
    }
    const curveEnds = curves.map((s) =>
      s.kind === "curve" ? s.points[s.points.length - 1].y : NaN,
    );
    expect(curveEnds).toContain(parentTop); // stub reaches the parent's top
    expect(curveEnds).toContain(childBottom); // drop reaches the child's bottom

    // Every drawn vertical line stays at the bus on one end and ends at a
    // box edge or the 8px cap on the other.
    const boxEdges = [0, childBottom, parentTop, parentTop + NODE_H];
    const verticals = segments.filter(
      (s) => s.kind === "line" && s.x1 === s.x2,
    );
    expect(verticals.length).toBeGreaterThanOrEqual(3); // stub, drop, caps
    for (const s of verticals) {
      if (s.kind !== "line") continue;
      const [lo, hi] = [Math.min(s.y1, s.y2), Math.max(s.y1, s.y2)];
      const nearBus = (y: number) =>
        Math.abs(y - bus.busY) <= EDGE_CORNER_R + 1e-9;
      expect(nearBus(lo) || nearBus(hi)).toBe(true);
      const far = nearBus(lo) ? hi : lo;
      const isEdge = boxEdges.some((y) => Math.abs(far - y) < 1e-9);
      const isCap = Math.abs(far - (bus.busY + 8)) < 1e-9;
      expect(isEdge || isCap).toBe(true);
    }
  });
});

describe("familyBusPlan clamp fallback", () => {
  const mk = (id: string, generation: number): KinshipNode => ({
    id,
    person: person(id),
    generation,
    role: "spouse",
  });

  it("clamps the bus into the gap when a drag inverts the row gap", () => {
    // A dragged couple sits below their child: stubY > child top, so no
    // stagger offset fits the gap; the bus clamps to the gap midpoint and
    // stays strictly between the stub row and the children row.
    const positioned: PositionedNode[] = [
      { node: mk("P", 2), x: 0, y: 200 },
      { node: mk("C", 0), x: 300, y: 0 },
    ];
    const edges: KinshipEdge[] = [{ from: "C", to: "P", kind: "parent" }];
    const plan = familyBusPlan(positioned, edges);
    expect(plan.buses).toHaveLength(1);
    const bus = plan.buses[0];
    expect(bus.stubY).toBe(200 + NODE_H);
    expect(bus.busY).toBeGreaterThan(0);
    expect(bus.busY).toBeLessThan(bus.stubY);
    expect(bus.busY).toBe((bus.stubY + 0) / 2);
  });
});
