export type Sex = "M" | "F" | "U";

export interface Individual {
  /** XREF id without the surrounding `@`, e.g. `I1` for `@I1@`. */
  id: string;
  name: string;
  sex: Sex;
  birthPlace: string;
  birthDate: string;
  deathPlace: string;
  deathDate: string;
  /** Family this individual is a child of; empty when absent. */
  familyAsChild: string;
  /** Families this individual is a spouse in; empty when absent. */
  familiesAsSpouse: string[];
}

export interface Family {
  id: string;
  husbandId: string;
  wifeId: string;
  childIds: string[];
}

export interface GedcomData {
  individuals: Record<string, Individual>;
  families: Record<string, Family>;
}