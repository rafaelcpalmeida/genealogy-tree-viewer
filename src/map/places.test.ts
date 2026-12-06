import { describe, expect, it } from "vitest";
import type { GedcomData, Individual } from "../gedcom/types";
import { collectPlaces, groupPlaces } from "./places";

function person(id: string, name: string, partial: Partial<Individual> = {}): Individual {
  return {
    id,
    name,
    sex: "U",
    birthPlace: "",
    birthDate: "",
    deathPlace: "",
    deathDate: "",
    familyAsChild: "",
    familiesAsSpouse: [],
    ...partial,
  };
}

function dataWith(individuals: Individual[]): GedcomData {
  return {
    individuals: Object.fromEntries(individuals.map((p) => [p.id, p])),
    families: {},
  };
}

describe("collectPlaces", () => {
  it("extracts birth and death occurrences", () => {
    const result = collectPlaces(
      dataWith([
        person("I1", "Ada Lovelace", {
          birthPlace: "London, England",
          birthDate: "1815",
          deathPlace: "Oratory Register, London",
          deathDate: "1852",
        }),
      ]),
    );
    expect(result).toEqual([
      {
        place: "London, England",
        kind: "birth",
        personId: "I1",
        personName: "Ada Lovelace",
        date: "1815",
      },
      {
        place: "Oratory Register, London",
        kind: "death",
        personId: "I1",
        personName: "Ada Lovelace",
        date: "1852",
      },
    ]);
  });

  it("skips empty place strings", () => {
    const result = collectPlaces(
      dataWith([
        person("I1", "No Places", {}),
        person("I2", "Only Birth", { birthPlace: "Paris, France" }),
      ]),
    );
    expect(result).toHaveLength(1);
    expect(result[0].place).toBe("Paris, France");
    expect(result[0].kind).toBe("birth");
  });
});

describe("groupPlaces", () => {
  it("groups by raw place string with counts and stable order", () => {
    const groups = groupPlaces([
      { place: "Rome, Italy", kind: "birth", personId: "I1", personName: "A", date: "" },
      { place: "Paris, France", kind: "death", personId: "I2", personName: "B", date: "" },
      { place: "Rome, Italy", kind: "death", personId: "I3", personName: "C", date: "" },
    ]);
    expect(groups.map((g) => g.place)).toEqual(["Rome, Italy", "Paris, France"]);
    expect(groups[0].occurrences).toHaveLength(2);
    expect(groups[1].occurrences).toHaveLength(1);
  });
});