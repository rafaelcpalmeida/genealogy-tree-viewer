import { describe, expect, it } from "vitest";
import type { Family, GedcomData, Individual } from "../gedcom";
import { buildKinship, type KinshipEdge, type KinshipNode } from "./kinship";
import {
  COL_W,
  NODE_H,
  NODE_W,
  ROW_H,
  layout,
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