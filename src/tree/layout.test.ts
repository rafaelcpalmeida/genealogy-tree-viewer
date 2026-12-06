import { describe, expect, it } from "vitest";
import type { Family, GedcomData, Individual } from "../gedcom";
import { buildKinship } from "./kinship";
import {
  COL_W,
  NODE_H,
  NODE_W,
  layout,
  resolveX,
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

describe("resolveX", () => {
  it("centers a unit on the desired center when there is room", () => {
    expect(resolveX(100, 40, 0)).toBe(80);
  });

  it("never places a unit left of the cursor", () => {
    expect(resolveX(10, 40, 50)).toBe(50);
  });

  it("places units without a desired center at the cursor", () => {
    expect(resolveX(null, 40, 70)).toBe(70);
  });
});