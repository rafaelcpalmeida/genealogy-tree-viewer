import { describe, expect, it } from "vitest";
import { collectPlaces, groupPlaces } from "../map/places";
import { parseGedcom } from "../gedcom";
import { buildKinship } from "../tree/kinship";
import { demoGed } from "./index";

describe("demo fixture", () => {
  const data = parseGedcom(demoGed);

  it("parses into at least 35 individuals and 12 families", () => {
    expect(Object.keys(data.individuals).length).toBeGreaterThanOrEqual(35);
    expect(Object.keys(data.families).length).toBeGreaterThanOrEqual(12);
  });

  it("keeps the cousin marriage's shared grandparents single-instance", () => {
    // I27 is the child of first cousins I14 and I17; both lines reach the
    // same grandparent pair I1/I2, which must appear once with two paths.
    const { nodes, edges } = buildKinship(data, "I27");
    for (const id of ["I1", "I2"]) {
      expect(nodes.filter((n) => n.id === id)).toHaveLength(1);
      const incoming = edges.filter(
        (e) => e.kind === "parent" && e.to === id,
      );
      expect(incoming).toHaveLength(2);
    }
  });

  it("keeps the multi-partner spouse in two families", () => {
    // I6 Heinrich Berger has two FAMS links (F4 and F7).
    expect(data.individuals.I6.familiesAsSpouse).toHaveLength(2);
  });

  it("contains the unresolved historical-style place", () => {
    const places = groupPlaces(collectPlaces(data)).map((g) => g.place);
    expect(places).toContain("Preßburg, Königreich Ungarn");
  });
});
