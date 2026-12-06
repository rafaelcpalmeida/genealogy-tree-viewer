import type { Family, GedcomData, Individual } from "./types";

// Input must be UTF-8 text; latin-1 GEDCOM files may show mangled characters.

interface Line {
  level: number;
  xref: string;
  tag: string;
  value: string;
}

interface Node {
  tag: string;
  value: string;
  xref: string;
  children: Node[];
}

const LINE = /^(\d+)(?:\s+(@[^@\s]*@))?(?:\s+(\S+))?(?:\s+(.*))?$/;

function parseLine(line: string): Line | null {
  const m = LINE.exec(line);
  if (!m) return null;
  return {
    level: Number(m[1]),
    xref: m[2] ?? "",
    tag: m[3] ?? "",
    value: (m[4] ?? "").trim(),
  };
}

/** `@I123@` becomes `I123`; anything else passes through unchanged. */
function xrefId(xref: string): string {
  return xref.startsWith("@") && xref.endsWith("@") && xref.length > 2
    ? xref.slice(1, -1)
    : xref;
}

/** Strip the `/` wrappers GEDCOM uses around birth names. */
function stripName(value: string): string {
  return value.length >= 2 && value.startsWith("/") && value.endsWith("/")
    ? value.slice(1, -1)
    : value;
}

function childValue(node: Node, tag: string): string {
  return node.children.find((c) => c.tag === tag)?.value ?? "";
}

/** Xref of a child line; GEDCOM puts it either before or after the tag. */
function childXref(node: Node): string {
  return xrefId(node.xref || node.value);
}

function parseIndividual(id: string, node: Node): Individual {
  const ind: Individual = {
    id,
    name: "",
    sex: "U",
    birthPlace: "",
    birthDate: "",
    deathPlace: "",
    deathDate: "",
    familyAsChild: "",
    familiesAsSpouse: [],
  };
  for (const child of node.children) {
    switch (child.tag) {
      case "NAME":
        ind.name = stripName(child.value);
        break;
      case "SEX":
        ind.sex = child.value === "M" || child.value === "F" ? child.value : "U";
        break;
      case "BIRT":
        ind.birthPlace = childValue(child, "PLAC");
        ind.birthDate = childValue(child, "DATE");
        break;
      case "DEAT":
        ind.deathPlace = childValue(child, "PLAC");
        ind.deathDate = childValue(child, "DATE");
        break;
      case "FAMC":
        ind.familyAsChild = childXref(child);
        break;
      case "FAMS": {
        const fam = childXref(child);
        if (fam) ind.familiesAsSpouse.push(fam);
        break;
      }
    }
  }
  return ind;
}

function parseFamily(id: string, node: Node): Family {
  const fam: Family = { id, husbandId: "", wifeId: "", childIds: [] };
  for (const child of node.children) {
    switch (child.tag) {
      case "HUSB":
        fam.husbandId = childXref(child);
        break;
      case "WIFE":
        fam.wifeId = childXref(child);
        break;
      case "CHID": {
        const childId = childXref(child);
        if (childId) fam.childIds.push(childId);
        break;
      }
    }
  }
  return fam;
}

export function parseGedcom(text: string): GedcomData {
  const individuals: Record<string, Individual> = {};
  const families: Record<string, Family> = {};

  // Walk the level tree: stack[i] holds the node at level i.
  const stack: Node[] = [];
  const records: Node[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = parseLine(raw);
    if (!line) continue; // malformed line: skip, do not throw
    if (line.level === 0) {
      const node: Node = { tag: line.tag, value: line.value, xref: line.xref, children: [] };
      stack.length = 1;
      stack[0] = node;
      records.push(node);
    } else {
      const parent = stack[line.level - 1];
      if (!parent) continue; // orphaned nesting: skip
      const node: Node = { tag: line.tag, value: line.value, xref: line.xref, children: [] };
      parent.children.push(node);
      stack.length = line.level;
      stack[line.level] = node;
    }
  }

  for (const node of records) {
    const id = xrefId(node.xref);
    if (!id) continue;
    if (node.tag === "INDI") individuals[id] = parseIndividual(id, node);
    else if (node.tag === "FAM") families[id] = parseFamily(id, node);
    // All other record types are ignored.
  }

  // Backfill reciprocal links: some exporters list HUSB/WIFE/CHID in the FAM
  // record but omit the FAMS/FAMC tags on the individuals.
  for (const fam of Object.values(families)) {
    for (const spouseId of [fam.husbandId, fam.wifeId]) {
      const spouse = individuals[spouseId];
      if (spouse && !spouse.familiesAsSpouse.includes(fam.id)) {
        spouse.familiesAsSpouse.push(fam.id);
      }
    }
    for (const childId of fam.childIds) {
      const child = individuals[childId];
      if (child && !child.familyAsChild) child.familyAsChild = fam.id;
    }
  }

  return { individuals, families };
}