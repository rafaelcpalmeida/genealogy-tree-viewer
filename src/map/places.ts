import type { GedcomData } from "../gedcom";

export interface PlaceOccurrence {
  place: string;
  kind: "birth" | "death";
  personId: string;
  personName: string;
  date: string;
}

export function collectPlaces(data: GedcomData): PlaceOccurrence[] {
  const out: PlaceOccurrence[] = [];
  for (const person of Object.values(data.individuals)) {
    if (person.birthPlace) {
      out.push({
        place: person.birthPlace,
        kind: "birth",
        personId: person.id,
        personName: person.name,
        date: person.birthDate,
      });
    }
    if (person.deathPlace) {
      out.push({
        place: person.deathPlace,
        kind: "death",
        personId: person.id,
        personName: person.name,
        date: person.deathDate,
      });
    }
  }
  return out;
}

export function groupPlaces(
  occurrences: PlaceOccurrence[],
): { place: string; occurrences: PlaceOccurrence[] }[] {
  const groups: { place: string; occurrences: PlaceOccurrence[] }[] = [];
  const byPlace = new Map<string, { place: string; occurrences: PlaceOccurrence[] }>();
  for (const occurrence of occurrences) {
    let group = byPlace.get(occurrence.place);
    if (!group) {
      group = { place: occurrence.place, occurrences: [] };
      byPlace.set(occurrence.place, group);
      groups.push(group);
    }
    group.occurrences.push(occurrence);
  }
  return groups;
}