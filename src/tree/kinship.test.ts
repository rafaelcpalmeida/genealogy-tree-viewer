import { describe, expect, it } from "vitest";
import type { Family, GedcomData, Individual } from "../gedcom";
import { parseGedcom } from "../gedcom";
import { demoGed } from "../demo";
import { buildKinship, type KinshipNode } from "./kinship";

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

function nodeOf(nodes: KinshipNode[], id: string): KinshipNode {
  const node = nodes.find((n) => n.id === id);
  if (!node) throw new Error(`missing node ${id}`);
  return node;
}

describe("buildKinship", () => {
  it("includes ancestors two generations up via FAMC", () => {
    const data = makeData(
      [
        person("R", { familyAsChild: "FAM_P" }),
        person("P1", { familyAsChild: "FAM_GP" }),
        person("P2", { familyAsChild: "FAM_GP" }),
        person("GP1"),
        person("GP2"),
      ],
      [
        family("FAM_P", { husbandId: "P1", wifeId: "P2", childIds: ["R"] }),
        family("FAM_GP", { husbandId: "GP1", wifeId: "GP2", childIds: ["P1"] }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "P1").generation).toBe(-1);
    expect(nodeOf(nodes, "P1").role).toBe("ancestor");
    expect(nodeOf(nodes, "GP1").generation).toBe(-2);
    expect(nodeOf(nodes, "GP2").role).toBe("ancestor");
    expect(edges).toContainEqual({ from: "R", to: "P1", kind: "parent" });
    expect(edges).toContainEqual({ from: "P1", to: "GP1", kind: "parent" });
  });

  it("includes descendants downward via FAM CHID", () => {
    const data = makeData(
      [
        person("R", { familiesAsSpouse: ["FAM_R"] }),
        person("S", { familiesAsSpouse: ["FAM_R"] }),
        person("C1", { familyAsChild: "FAM_R", familiesAsSpouse: ["FAM_C"] }),
        person("C1S", { familiesAsSpouse: ["FAM_C"] }),
        person("G1", { familyAsChild: "FAM_C" }),
      ],
      [
        family("FAM_R", { husbandId: "R", wifeId: "S", childIds: ["C1"] }),
        family("FAM_C", { husbandId: "C1", wifeId: "C1S", childIds: ["G1"] }),
      ],
    );
    const { nodes } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "C1").generation).toBe(1);
    // C1 has a partner in the diagram but keeps its blood-line role.
    expect(nodeOf(nodes, "C1").role).toBe("descendant");
    expect(nodeOf(nodes, "G1").generation).toBe(2);
    expect(nodeOf(nodes, "G1").role).toBe("descendant");
  });

  it("includes siblings of the root", () => {
    const data = makeData(
      [
        person("R", { familyAsChild: "FAM_R" }),
        person("SIB", { familyAsChild: "FAM_R" }),
        person("P1"),
        person("P2"),
      ],
      [family("FAM_R", { husbandId: "P1", wifeId: "P2", childIds: ["R", "SIB"] })],
    );
    const { nodes, edges } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "SIB").generation).toBe(0);
    expect(nodeOf(nodes, "SIB").role).toBe("sibling");
    expect(edges).toContainEqual({ from: "SIB", to: "P1", kind: "parent" });
    expect(edges).toContainEqual({ from: "SIB", to: "P2", kind: "parent" });
  });

  it("includes the root's spouse at generation 0", () => {
    const data = makeData(
      [
        person("R", { familiesAsSpouse: ["FAM_R"] }),
        person("S", { familiesAsSpouse: ["FAM_R"] }),
      ],
      [family("FAM_R", { husbandId: "R", wifeId: "S", childIds: [] })],
    );
    const { nodes, edges } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "S").generation).toBe(0);
    expect(nodeOf(nodes, "S").role).toBe("spouse");
    expect(edges).toContainEqual({ from: "R", to: "S", kind: "spouse" });
  });

  it("keeps a descendant's spouse as spouse", () => {
    const data = makeData(
      [
        person("R", { familiesAsSpouse: ["FR"] }),
        person("S", { familiesAsSpouse: ["FR"] }),
        person("C", { familyAsChild: "FR", familiesAsSpouse: ["FC"] }),
        person("CS", { familiesAsSpouse: ["FC"] }),
      ],
      [
        family("FR", { husbandId: "R", wifeId: "S", childIds: ["C"] }),
        family("FC", { husbandId: "C", wifeId: "CS", childIds: [] }),
      ],
    );
    const { nodes } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "C").role).toBe("descendant");
    expect(nodeOf(nodes, "CS").role).toBe("spouse");
  });

  it("does not hang or duplicate on a FAMC cycle", () => {
    // Malformed data: A is a child of B and B is a child of A.
    const data = makeData(
      [
        person("A", { familyAsChild: "FAM_1" }),
        person("B", { familyAsChild: "FAM_2" }),
      ],
      [
        family("FAM_1", { husbandId: "B", childIds: ["A"] }),
        family("FAM_2", { husbandId: "A", childIds: ["B"] }),
      ],
    );
    const { nodes } = buildKinship(data, "A", "family");
    expect(nodes.filter((n) => n.id === "A")).toHaveLength(1);
    expect(nodes.filter((n) => n.id === "B")).toHaveLength(1);
  });

  it("yields an empty diagram for an unknown root id", () => {
    const data = makeData([person("R")], []);
    const { nodes, edges } = buildKinship(data, "NOPE", "family");
    expect(nodes).toEqual([]);
    expect(edges).toEqual([]);
  });
});

describe("buildKinship spouse role priority", () => {
  it("keeps blood-line roles for partners (demo GEDCOM)", () => {
    // I33 and I34 are the parents of root I36 and each other's partners.
    const { nodes, edges } = buildKinship(parseGedcom(demoGed), "I36", "family");
    expect(nodeOf(nodes, "I36").role).toBe("root");
    expect(nodeOf(nodes, "I33").role).toBe("ancestor");
    expect(nodeOf(nodes, "I34").role).toBe("ancestor");
    expect(edges).toContainEqual({ from: "I33", to: "I34", kind: "spouse" });
  });

  it("keeps an ancestor without a partner in the diagram as ancestor", () => {
    // P1 is a parent of R with no spouse anywhere in the data.
    const data = makeData(
      [
        person("R", { familyAsChild: "FAM_R" }),
        person("P1"),
      ],
      [family("FAM_R", { husbandId: "P1", childIds: ["R"] })],
    );
    const { nodes } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "P1").role).toBe("ancestor");
  });

  it("keeps a sibling with a partner as sibling", () => {
    const data = makeData(
      [
        person("R", { familyAsChild: "FAM_R" }),
        person("SIB", { familyAsChild: "FAM_R", familiesAsSpouse: ["FAM_S"] }),
        person("SP", { familiesAsSpouse: ["FAM_S"] }),
        person("P1"),
        person("P2"),
      ],
      [
        family("FAM_R", { husbandId: "P1", wifeId: "P2", childIds: ["R", "SIB"] }),
        family("FAM_S", { husbandId: "SIB", wifeId: "SP", childIds: [] }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "SIB").role).toBe("sibling");
    expect(nodeOf(nodes, "SIB").generation).toBe(0);
    expect(nodeOf(nodes, "SP").role).toBe("spouse");
    expect(edges).toContainEqual({ from: "SIB", to: "SP", kind: "spouse" });
  });
});

describe("buildKinship whole-family component", () => {
  it("includes both marriages and all their children", () => {
    // I1 has two wives: I2 (root) and I3. I4 is I2's child, I5 is I3's.
    const data = makeData(
      [
        person("I1", { familiesAsSpouse: ["FA", "FB"] }),
        person("I2", { familiesAsSpouse: ["FA"] }),
        person("I3", { familiesAsSpouse: ["FB"] }),
        person("I4", { familyAsChild: "FA" }),
        person("I5", { familyAsChild: "FB" }),
      ],
      [
        family("FA", { husbandId: "I1", wifeId: "I2", childIds: ["I4"] }),
        family("FB", { husbandId: "I1", wifeId: "I3", childIds: ["I5"] }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "I2", "family");
    // Everyone in the component is present: the husband, his other wife,
    // and the children of both marriages.
    for (const id of ["I1", "I3", "I4", "I5"]) {
      expect(nodes.some((n) => n.id === id)).toBe(true);
    }
    expect(nodeOf(nodes, "I1").role).toBe("spouse");
    expect(nodeOf(nodes, "I4").role).toBe("descendant");
    // I5 is the root's step-child through the husband's other marriage:
    // no blood-line role and no spouse link of her own.
    expect(nodeOf(nodes, "I5").role).toBe("relative");
    expect(edges).toContainEqual({ from: "I4", to: "I1", kind: "parent" });
    expect(edges).toContainEqual({ from: "I5", to: "I3", kind: "parent" });
    expect(edges).toContainEqual({ from: "I1", to: "I3", kind: "spouse" });
  });

  it("includes a sibling's child as a relative", () => {
    // R and SIB share parents P1/P2; SIB's child C is R's cousin.
    const data = makeData(
      [
        person("R", { familyAsChild: "FP", familiesAsSpouse: [] }),
        person("SIB", { familyAsChild: "FP", familiesAsSpouse: ["FS"] }),
        person("SP", { familiesAsSpouse: ["FS"] }),
        person("C", { familyAsChild: "FS" }),
        person("P1"),
        person("P2"),
      ],
      [
        family("FP", { husbandId: "P1", wifeId: "P2", childIds: ["R", "SIB"] }),
        family("FS", { husbandId: "SIB", wifeId: "SP", childIds: ["C"] }),
      ],
    );
    const { nodes } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "C").role).toBe("relative");
    // A child sits one generation below its parent's row.
    expect(nodeOf(nodes, "C").generation).toBe(1);
    expect(nodeOf(nodes, "SP").role).toBe("spouse");
  });

  it("demotes in-laws married to each other to relative", () => {
    // R marries S; S's parents SP1/SP2 are married to each other and to
    // nobody in the blood line, so neither is a spouse.
    const data = makeData(
      [
        person("R", { familiesAsSpouse: ["FR"] }),
        person("S", { familyAsChild: "FS", familiesAsSpouse: ["FR"] }),
        person("SP1", { familiesAsSpouse: ["FSP"] }),
        person("SP2", { familiesAsSpouse: ["FSP"] }),
      ],
      [
        family("FR", { husbandId: "R", wifeId: "S", childIds: [] }),
        family("FS", { husbandId: "SP1", wifeId: "SP2", childIds: ["S"] }),
        family("FSP", { husbandId: "SP1", wifeId: "SP2" }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "SP1").role).toBe("relative");
    expect(nodeOf(nodes, "SP2").role).toBe("relative");
    // The marriage itself is still drawn.
    expect(edges).toContainEqual({ from: "SP1", to: "SP2", kind: "spouse" });
  });

  it("includes the spouse's parents as relatives", () => {
    // R marries S; S's father SP (no spouse link of his own) joins in.
    const data = makeData(
      [
        person("R", { familiesAsSpouse: ["FR"] }),
        person("S", { familyAsChild: "FS", familiesAsSpouse: ["FR"] }),
        person("SP", { familiesAsSpouse: [] }),
      ],
      [
        family("FR", { husbandId: "R", wifeId: "S", childIds: [] }),
        family("FS", { husbandId: "SP", childIds: ["S"] }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "SP").role).toBe("relative");
    // A parent sits one generation above their child's row.
    expect(nodeOf(nodes, "SP").generation).toBe(-1);
    expect(edges).toContainEqual({ from: "S", to: "SP", kind: "parent" });
  });

  it("treats a half-sibling from another family as a sibling", () => {
    // R and H share father F but come from different FAMC families.
    const data = makeData(
      [
        person("R", { familyAsChild: "F1" }),
        person("H", { familyAsChild: "F2" }),
        person("F", { familiesAsSpouse: ["F1", "F2"] }),
        person("M1", { familiesAsSpouse: ["F1"] }),
        person("M2", { familiesAsSpouse: ["F2"] }),
      ],
      [
        family("F1", { husbandId: "F", wifeId: "M1", childIds: ["R"] }),
        family("F2", { husbandId: "F", wifeId: "M2", childIds: ["H"] }),
      ],
    );
    const { nodes } = buildKinship(data, "R", "family");
    expect(nodeOf(nodes, "H").role).toBe("sibling");
    expect(nodeOf(nodes, "H").generation).toBe(0);
  });
});

describe("buildKinship with pedigree collapse", () => {
  // Root's parents (F, M) are first cousins: their parents (A1, A2) are
  // siblings sharing the grandparent pair GP1/GP2.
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

  it("keeps shared ancestors single-instance with all parent edges", () => {
    const { nodes, edges } = buildKinship(cousinParentsData(), "R", "family");
    for (const id of ["GP1", "GP2"]) {
      expect(nodes.filter((n) => n.id === id)).toHaveLength(1);
      expect(nodeOf(nodes, id).generation).toBe(-3);
      // One incoming parent edge per path (via A1 and via A2).
      const incoming = edges.filter(
        (e) => e.kind === "parent" && e.to === id,
      );
      expect(incoming).toHaveLength(2);
    }
    expect(nodes).toHaveLength(7); // no duplication anywhere
  });

  it("keeps ancestors single-instance when the root marries a cousin", () => {
    // C is the child of F's sibling; GP1/GP2 are shared via both lines.
    const data = makeData(
      [
        person("R", { familyAsChild: "FAM_A", familiesAsSpouse: ["FAM_ROOT"] }),
        person("C", { familyAsChild: "FAM_B", familiesAsSpouse: ["FAM_ROOT"] }),
        person("F", { familyAsChild: "FAM_GP" }),
        person("FamSib", { familyAsChild: "FAM_GP" }),
        person("GP1", { familiesAsSpouse: ["FAM_GP"] }),
        person("GP2", { familiesAsSpouse: ["FAM_GP"] }),
      ],
      [
        family("FAM_ROOT", { husbandId: "R", wifeId: "C", childIds: [] }),
        family("FAM_A", { husbandId: "F", childIds: ["R"] }),
        family("FAM_B", { husbandId: "FamSib", childIds: ["C"] }),
        family("FAM_GP", { husbandId: "GP1", wifeId: "GP2", childIds: ["F", "FamSib"] }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "R", "family");
    for (const id of ["GP1", "GP2"]) {
      expect(nodes.filter((n) => n.id === id)).toHaveLength(1);
    }
    expect(nodeOf(nodes, "C").role).toBe("spouse");
    expect(nodeOf(nodes, "C").generation).toBe(0);
    expect(edges).toContainEqual({ from: "R", to: "C", kind: "spouse" });
  });
});
describe("buildKinship spine scope", () => {
  it("keeps the blood line at demo root I27 and drops collateral in-laws", () => {
    // I27 Klara Weber: parents I14/I17 (first cousins), their parents I9/I5
    // and I6/I10, and the shared grandparent pair I1/I2 (pedigree collapse).
    // I13 joins as the spouse of ancestor I6 (his second wife). I33/I34 are
    // her father's sibling and his wife — collateral in-laws — and I24 is an
    // in-law of a cousin branch; none belongs to the spine.
    const data = parseGedcom(demoGed);
    const { nodes } = buildKinship(data, "I27", "spine");
    const ids = nodes.map((n) => n.id).sort();
    expect(ids).toEqual(
      [
        "I1",
        "I2",
        "I5",
        "I6",
        "I9",
        "I10",
        "I13",
        "I14",
        "I17",
        "I27",
        "I28",
      ].sort(),
    );
    expect(new Set(ids).size).toBe(ids.length);
    // Shared ancestors appear once.
    for (const id of ["I1", "I2"]) {
      expect(nodes.filter((n) => n.id === id)).toHaveLength(1);
    }
    expect(nodeOf(nodes, "I27").role).toBe("root");
    expect(nodeOf(nodes, "I14").role).toBe("ancestor");
    expect(nodeOf(nodes, "I17").role).toBe("ancestor");
    expect(nodeOf(nodes, "I28").role).toBe("sibling");
  });

  it("includes the spouses of blood-line people only", () => {
    // R's sibling SB married SP; SP's parents SP1/SP2 are in-laws of an
    // in-law chain and stay out. R's own spouse S is in.
    const data = makeData(
      [
        person("R", { familyAsChild: "FP", familiesAsSpouse: ["FR"] }),
        person("S", { familiesAsSpouse: ["FR"] }),
        person("SB", { familyAsChild: "FP", familiesAsSpouse: ["FS"] }),
        person("SP", { familyAsChild: "FSP", familiesAsSpouse: ["FS"] }),
        person("SP1", { familiesAsSpouse: ["FSP"] }),
        person("SP2", { familiesAsSpouse: ["FSP"] }),
        person("RP1", { familiesAsSpouse: ["FP"] }),
        person("RP2", { familiesAsSpouse: ["FP"] }),
      ],
      [
        family("FP", { husbandId: "RP1", wifeId: "RP2", childIds: ["R", "SB"] }),
        family("FR", { husbandId: "R", wifeId: "S" }),
        family("FS", { husbandId: "SB", wifeId: "SP" }),
        family("FSP", { husbandId: "SP1", wifeId: "SP2", childIds: ["SP"] }),
      ],
    );
    const { nodes, edges } = buildKinship(data, "R", "spine");
    const ids = nodes.map((n) => n.id).sort();
    // R's parents (ancestors), sibling SB, both spouses; the in-law parents
    // SP1/SP2 stay out.
    expect(ids).toEqual(["R", "S", "SB", "SP", "RP1", "RP2"].sort());
    // The in-law parents' marriage is not drawn either.
    expect(edges.some((e) => e.from === "SP1" || e.to === "SP1")).toBe(false);
    expect(nodeOf(nodes, "RP1").role).toBe("ancestor");
    expect(nodeOf(nodes, "S").role).toBe("spouse");
    expect(nodeOf(nodes, "SP").role).toBe("spouse");
    expect(edges).toContainEqual({ from: "SB", to: "SP", kind: "spouse" });
  });

  it("includes descendants and their spouses, not their in-law chains", () => {
    // R's child C married CS; CS's parents CSP1/CSP2 stay out.
    const data = makeData(
      [
        person("R", { familiesAsSpouse: ["FR"] }),
        person("S", { familiesAsSpouse: ["FR"] }),
        person("C", { familyAsChild: "FR", familiesAsSpouse: ["FC"] }),
        person("CS", { familiesAsSpouse: ["FC"] }),
        person("CSP1", { familiesAsSpouse: ["FCS"] }),
        person("CSP2", { familiesAsSpouse: ["FCS"] }),
      ],
      [
        family("FR", { husbandId: "R", wifeId: "S", childIds: ["C"] }),
        family("FC", { husbandId: "C", wifeId: "CS" }),
        family("FCS", { husbandId: "CSP1", wifeId: "CSP2", childIds: ["CS"] }),
      ],
    );
    const { nodes } = buildKinship(data, "R", "spine");
    const ids = nodes.map((n) => n.id).sort();
    expect(ids).toEqual(["R", "S", "C", "CS"].sort());
    expect(nodeOf(nodes, "C").role).toBe("descendant");
    expect(nodeOf(nodes, "CS").role).toBe("spouse");
  });

  it("draws a pedigree collapse once with both paths", () => {
    // Root's parents F/M are first cousins sharing the GP couple.
    const data = makeData(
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
    const { nodes, edges } = buildKinship(data, "R", "spine");
    // R, parents F/M, cousins' parents A1/A2 and the shared GP couple.
    expect(nodes.map((n) => n.id).sort()).toEqual(
      ["R", "F", "M", "A1", "A2", "GP1", "GP2"].sort(),
    );
    for (const id of ["GP1", "GP2"]) {
      expect(nodes.filter((n) => n.id === id)).toHaveLength(1);
      expect(edges.filter((e) => e.kind === "parent" && e.to === id)).toHaveLength(2);
    }
  });

  it("family scope still returns the 22-node component at demo root I17", () => {
    // Grete Berger's whole connected family: both of her father's marriages,
    // the in-law branches and the cousins' families.
    const { nodes } = buildKinship(parseGedcom(demoGed), "I17", "family");
    expect(nodes).toHaveLength(22);
  });
});
