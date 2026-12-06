import { describe, expect, it } from "vitest";
import { parseGedcom } from "./parser";

const SAMPLE = [
  "0 HEAD",
  "1 SOUR Test",
  "0 @I1@ INDI",
  "1 NAME /Anderson, John/",
  "2 SURN Anderson",
  "1 SEX M",
  "1 BIRT",
  "2 DATE 1 JAN 1900",
  "2 PLAC Springfield, IL",
  "1 DEAT",
  "2 DATE 2 FEB 1980",
  "2 PLAC Chicago, IL",
  "1 FAMS @F1@",
  "0 @I2@ INDI",
  "1 NAME /Miller, Mary/",
  "1 SEX F",
  "1 BIRT",
  "2 PLAC Peoria, IL",
  "0 @I3@ INDI",
  "1 NAME /Anderson, Peter/",
  "1 SEX M",
  "1 BOGUS some unknown tag value",
  "1 FAMC @F1@",
  "0 @F1@ FAM",
  "1 HUSB @I1@",
  "1 WIFE @I2@",
  "1 CHID @I3@",
  "0 TRRL",
  "1 GEDC",
  "2 VERS 5.5.1",
  "this line is malformed",
  "1 NAME /orphaned before any record/",
].join("\r\n");

describe("parseGedcom", () => {
  it("parses a CRLF sample into the expected model", () => {
    expect(parseGedcom(SAMPLE)).toEqual({
      individuals: {
        I1: {
          id: "I1",
          name: "Anderson, John",
          sex: "M",
          birthPlace: "Springfield, IL",
          birthDate: "1 JAN 1900",
          deathPlace: "Chicago, IL",
          deathDate: "2 FEB 1980",
          familyAsChild: "",
          familiesAsSpouse: ["F1"],
        },
        I2: {
          id: "I2",
          name: "Miller, Mary",
          sex: "F",
          birthPlace: "Peoria, IL",
          birthDate: "",
          deathPlace: "",
          deathDate: "",
          familyAsChild: "",
          // Backfilled from the FAM record: the individual has no FAMS tag.
          familiesAsSpouse: ["F1"],
        },
        I3: {
          id: "I3",
          name: "Anderson, Peter",
          sex: "M",
          birthPlace: "",
          birthDate: "",
          deathPlace: "",
          deathDate: "",
          familyAsChild: "F1",
          familiesAsSpouse: [],
        },
      },
      families: {
        F1: {
          id: "F1",
          husbandId: "I1",
          wifeId: "I2",
          childIds: ["I3"],
        },
      },
    });
  });

  it("defaults missing fields and ignores unknown tags, records, and malformed lines", () => {
    const data = parseGedcom("0 HEAD\r\n0 @I9@ INDI\r\n");
    expect(data.individuals["I9"]).toEqual({
      id: "I9",
      name: "",
      sex: "U",
      birthPlace: "",
      birthDate: "",
      deathPlace: "",
      deathDate: "",
      familyAsChild: "",
      familiesAsSpouse: [],
    });
    expect(data.families).toEqual({});
  });

  it("maps unknown sex values to U", () => {
    const data = parseGedcom("0 @I1@ INDI\r\n1 SEX X\r\n");
    expect(data.individuals["I1"]?.sex).toBe("U");
  });

  it("backfills family links from FAM records missing reciprocal tags", () => {
    const data = parseGedcom(
      [
        "0 @I1@ INDI",
        "1 NAME /Doe, John/",
        "0 @I2@ INDI",
        "1 NAME /Doe, Jane/",
        "0 @I3@ INDI",
        "1 NAME /Doe, Junior/",
        "0 @F1@ FAM",
        "1 HUSB @I1@",
        "1 CHID @I3@",
      ].join("\r\n"),
    );
    // Husband gets the family via HUSB; child via CHID, despite no FAMS/FAMC.
    expect(data.individuals["I1"]?.familiesAsSpouse).toEqual(["F1"]);
    expect(data.individuals["I3"]?.familyAsChild).toBe("F1");
    // Wife is not listed in the FAM record, so nothing is backfilled.
    expect(data.individuals["I2"]?.familiesAsSpouse).toEqual([]);
  });
});