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
  countEdgeCrossings,
  familyBusPlan,
  familyGroups,
  layout,
  pyramidLayout,
  type FamilyGroup,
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

describe("familyGroups", () => {
  // Two spouse units built directly (buildKinship would drop unrelated
  // people): couple A+B with child C, and childless couple D+E.
  function twoCouples(): { nodes: KinshipNode[]; edges: KinshipEdge[] } {
    const mk = (id: string, generation: number): KinshipNode => ({
      id,
      person: person(id),
      generation,
      role: "spouse",
    });
    const nodes = [mk("A", 0), mk("B", 0), mk("C", 1), mk("D", 0), mk("E", 0)];
    const edges: KinshipEdge[] = [
      { from: "A", to: "B", kind: "spouse" },
      { from: "C", to: "A", kind: "parent" },
      { from: "C", to: "B", kind: "parent" },
      { from: "D", to: "E", kind: "spouse" },
    ];
    return { nodes, edges };
  }

  it("draws one hull per spouse unit, wrapping only the spouses", () => {
    const { nodes, edges } = twoCouples();
    const positioned = layout(nodes, edges);
    const groups = familyGroups(positioned, edges);
    expect(groups).toHaveLength(2);
    // The A+B hull wraps the couple alone: their child C is not in it.
    const ab = groups.find(
      (g) => g.ids.includes("A") && g.ids.includes("B"),
    );
    expect(ab).toBeDefined();
    expect(ab!.ids.slice().sort()).toEqual(["A", "B"]);
    const posOf = new Map(positioned.map((p) => [p.node.id, p]));
    // Hull bounding box is the couple's row plus padding, stopping above
    // the child's row.
    const a = posOf.get("A")!;
    const b = posOf.get("B")!;
    expect(ab!.x).toBe(a.x - 10);
    expect(ab!.y).toBe(a.y - 10);
    expect(ab!.x + ab!.width).toBe(b.x + NODE_W + 10);
    expect(ab!.y + ab!.height).toBe(a.y + NODE_H + 10);
    expect(ab!.y + ab!.height).toBeLessThan(posOf.get("C")!.y);
  });

  it("gives a childless couple a hull around the couple alone", () => {
    const { nodes, edges } = twoCouples();
    const positioned = layout(nodes, edges);
    const groups = familyGroups(positioned, edges);
    const de = groups.find((g) => g.ids.includes("D") && g.ids.includes("E"));
    expect(de).toBeDefined();
    // Only the two spouses, no children pulled in.
    expect(de!.ids.slice().sort()).toEqual(["D", "E"]);
    const posOf = new Map(positioned.map((p) => [p.node.id, p]));
    const d = posOf.get("D")!;
    const e = posOf.get("E")!;
    expect(de!.y).toBe(Math.min(d.y, e.y) - 10);
    // Hull height is one node row plus padding (no children row).
    expect(de!.height).toBe(NODE_H + 20);
  });

  // Regression: a person who is a child in one family and a spouse in another
  // used to sit inside two hulls, so the hull rects overlapped. Hulls now
  // wrap only spouse units; check every demo GEDCOM individual as root.
  it("keeps hull rects disjoint for every demo GEDCOM root", () => {
    const data = parseGedcom(demoGed);
    const strictOverlap = (a: FamilyGroup, b: FamilyGroup): boolean =>
      Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
      Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
    for (const rootId of Object.keys(data.individuals)) {
      const { nodes, edges } = buildKinship(data, rootId);
      const hulls = familyGroups(layout(nodes, edges), edges);
      for (let i = 0; i < hulls.length; i++) {
        for (let j = i + 1; j < hulls.length; j++) {
          expect(strictOverlap(hulls[i], hulls[j]), rootId).toBe(false);
        }
      }
    }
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

  it("leaves childless couples unrouted", () => {
    const nodes = [mk("D", 0), mk("E", 0)];
    const edges: KinshipEdge[] = [{ from: "D", to: "E", kind: "spouse" }];
    const positioned = layout(nodes, edges);
    const plan = familyBusPlan(positioned, edges);
    expect(plan.direct).toEqual([]);
    expect(plan.buses).toEqual([]);
  });
});

// Side families: units with no blood-line member sit outwards, next to the
// blood-line node (the anchor) they connect to.

// Root R with sibling SB; SB's spouse SP; SP's parents SP1/SP2. The
// in-law parents are the side unit: no blood-line role, connected to the
// blood line over SP's spouse edge to SB.
function sideFamilyData(): GedcomData {
  return makeData(
    [
      person("R", { familyAsChild: "FAM_ROOT", familiesAsSpouse: ["FAM_R"] }),
      person("S", { familiesAsSpouse: ["FAM_R"] }),
      person("SB", { familyAsChild: "FAM_ROOT", familiesAsSpouse: ["FAM_SB"] }),
      person("SP", { familyAsChild: "FAM_SP", familiesAsSpouse: ["FAM_SB"] }),
      person("SP1", { familiesAsSpouse: ["FAM_SP"] }),
      person("SP2", { familiesAsSpouse: ["FAM_SP"] }),
      person("RP1", { familiesAsSpouse: ["FAM_ROOT"] }),
      person("RP2", { familiesAsSpouse: ["FAM_ROOT"] }),
    ],
    [
      family("FAM_ROOT", {
        husbandId: "RP1",
        wifeId: "RP2",
        childIds: ["R", "SB"],
      }),
      family("FAM_R", { husbandId: "R", wifeId: "S" }),
      family("FAM_SB", { husbandId: "SB", wifeId: "SP" }),
      family("FAM_SP", { husbandId: "SP1", wifeId: "SP2" }),
    ],
  );
}

describe("side family placement", () => {
  it("places the in-law parents' unit right of the sibling anchor", () => {
    const { nodes, edges } = buildKinship(sideFamilyData(), "R");
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    // Deterministic for the same input.
    expect(positioned).toEqual(layout(nodes, edges));
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    const sb = byId.get("SB")!;
    const root = byId.get("R")!;
    // The sibling sits right of the root, so its in-law family goes further
    // right: the side unit starts right of the sibling itself.
    expect(sb.x).toBeGreaterThan(root.x);
    expect(byId.get("SP1")!.x).toBeGreaterThan(sb.x);
    expect(byId.get("SP2")!.x).toBeGreaterThan(sb.x);
  });

  it("places the side unit left when the anchor is left of the root", () => {
    // Hand-built: SB's parents BP1/BP2 pack first, so SB (and its spouse SP)
    // end up left of R; SP's parents F1/F2 are the side unit anchored at SB.
    const mk = (
      id: string,
      generation: number,
      role: KinshipNode["role"],
    ): KinshipNode => ({ id, person: person(id), generation, role });
    const nodes = [
      mk("SB", 0, "sibling"),
      mk("SP", 0, "spouse"),
      mk("R", 0, "root"),
      mk("BP1", -1, "relative"),
      mk("BP2", -1, "relative"),
      mk("AP1", -1, "ancestor"),
      mk("AP2", -1, "ancestor"),
      mk("F1", -1, "relative"),
      mk("F2", -1, "relative"),
    ];
    const edges: KinshipEdge[] = [
      { from: "SB", to: "SP", kind: "spouse" },
      { from: "SB", to: "BP1", kind: "parent" },
      { from: "SB", to: "BP2", kind: "parent" },
      { from: "BP1", to: "BP2", kind: "spouse" },
      { from: "R", to: "AP1", kind: "parent" },
      { from: "R", to: "AP2", kind: "parent" },
      { from: "AP1", to: "AP2", kind: "spouse" },
      { from: "SP", to: "F1", kind: "parent" },
      { from: "SP", to: "F2", kind: "parent" },
      { from: "F1", to: "F2", kind: "spouse" },
    ];
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    expect(positioned).toEqual(layout(nodes, edges));
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    const sb = byId.get("SB")!;
    const root = byId.get("R")!;
    // The sibling sits left of the root, so the side unit goes further left.
    expect(sb.x).toBeLessThan(root.x);
    expect(byId.get("F1")!.x).toBeLessThan(sb.x);
    expect(byId.get("F2")!.x).toBeLessThan(sb.x);
  });

  it("stacks two side units on the same side outwards without overlap", () => {
    // SB (blood) married twice: SP and SG. Both spouses' parents units are
    // side units anchored at SB, so they must stack outward, not overlap.
    const mk = (
      id: string,
      generation: number,
      role: KinshipNode["role"],
    ): KinshipNode => ({ id, person: person(id), generation, role });
    const nodes = [
      mk("R", 0, "root"),
      mk("SB", 0, "sibling"),
      mk("SP", 0, "spouse"),
      mk("SG", 0, "spouse"),
      mk("F1", -1, "relative"),
      mk("F2", -1, "relative"),
      mk("G1", -1, "relative"),
      mk("G2", -1, "relative"),
    ];
    const edges: KinshipEdge[] = [
      { from: "SB", to: "SP", kind: "spouse" },
      { from: "SB", to: "SG", kind: "spouse" },
      { from: "SP", to: "F1", kind: "parent" },
      { from: "SP", to: "F2", kind: "parent" },
      { from: "F1", to: "F2", kind: "spouse" },
      { from: "SG", to: "G1", kind: "parent" },
      { from: "SG", to: "G2", kind: "parent" },
      { from: "G1", to: "G2", kind: "spouse" },
    ];
    const positioned = layout(nodes, edges);
    assertNoOverlaps(positioned);
    expect(positioned).toEqual(layout(nodes, edges));
    const byId = new Map(positioned.map((p) => [p.node.id, p]));
    const sb = byId.get("SB")!;
    const fLeft = Math.min(byId.get("F1")!.x, byId.get("F2")!.x);
    const gLeft = Math.min(byId.get("G1")!.x, byId.get("G2")!.x);
    // Both side units sit right of their anchor and clear of each other.
    expect(fLeft).toBeGreaterThan(sb.x);
    expect(gLeft).toBeGreaterThan(sb.x);
    expect(Math.abs(fLeft - gLeft)).toBeGreaterThanOrEqual(NODE_W + GAP_X);
  });
});
