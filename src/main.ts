import "leaflet/dist/leaflet.css";
import { decodeGedcom } from "./gedcom/decode";
import { parseGedcom, type GedcomData } from "./gedcom";
import { geocodePlace } from "./map/geocode";
import { renderMap, type MapPlace } from "./map/mapview";
import { collectPlaces, groupPlaces } from "./map/places";
import { buildKinship } from "./tree/kinship";
import { renderTree } from "./tree/treeview";

document.title = "Genealogy Tree Viewer";

const fileInput = document.querySelector<HTMLInputElement>("#file-input")!;
const tabMapBtn = document.querySelector<HTMLButtonElement>("#tab-map")!;
const tabTreeBtn = document.querySelector<HTMLButtonElement>("#tab-tree")!;
const mapPanel = document.querySelector<HTMLElement>("#map-panel")!;
const treePanel = document.querySelector<HTMLElement>("#tree-panel")!;
const mapEl = document.querySelector<HTMLElement>("#map")!;
const listEl = document.querySelector<HTMLElement>("#places-list")!;
const searchInput = document.querySelector<HTMLInputElement>("#person-search")!;
const searchResults = document.querySelector<HTMLElement>("#search-results")!;
const treeEl = document.querySelector<HTMLElement>("#tree-container")!;
const personPanel = document.querySelector<HTMLElement>("#person-panel")!;

let gedcom: GedcomData | null = null;

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  gedcom = parseGedcom(decodeGedcom(await file.arrayBuffer()));
  // Clear stale diagrams from a previously loaded file.
  treeEl.textContent = "";
  personPanel.textContent = "";
  tabTreeBtn.disabled = false;
  const groups = groupPlaces(collectPlaces(gedcom));

  listEl.textContent = "";
  listEl.append(
    statusLine("Geocoding " + groups.length + " places…", undefined),
  );

  const places: MapPlace[] = [];
  for (const group of groups) {
    places.push({
      place: group.place,
      latLon: await geocodePlace(group.place, fetch),
      occurrences: group.occurrences,
    });
  }

  renderMap(mapEl, places);
  renderList(listEl, places);
});

// Tabs
tabMapBtn.addEventListener("click", () => showTab("map"));
tabTreeBtn.addEventListener("click", () => showTab("tree"));

function showTab(tab: "map" | "tree"): void {
  const onMap = tab === "map";
  mapPanel.hidden = !onMap;
  treePanel.hidden = onMap;
  tabMapBtn.classList.toggle("active", onMap);
  tabTreeBtn.classList.toggle("active", !onMap);
}

// Person search: type a name, pick a result, open the tree with that root.
searchInput.addEventListener("input", () => {
  searchResults.textContent = "";
  if (!gedcom) return;
  const query = searchInput.value.trim().toLowerCase();
  if (!query) return;
  const matches = Object.values(gedcom.individuals)
    .filter((p) => p.name.toLowerCase().includes(query))
    .slice(0, 10);
  for (const person of matches) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = person.name || person.id;
    button.addEventListener("click", () => openTree(person.id));
    li.append(button);
    searchResults.append(li);
  }
  if (matches.length === 0) {
    searchResults.append(statusLine("No matching people.", undefined));
  }
});

// Map popups: "Show tree" switches to the tree tab with that person as root.
mapEl.addEventListener("click", (e) => {
  const button = (e.target as HTMLElement).closest<HTMLElement>(
    "[data-show-tree]",
  );
  if (button) openTree(button.dataset.showTree!);
});

function openTree(personId: string): void {
  if (!gedcom) return;
  showTab("tree");
  drawTree(personId);
}

function drawTree(personId: string): void {
  if (!gedcom) return;
  renderTree(
    treeEl,
    buildKinship(gedcom, personId),
    (id) => renderPersonPanel(id),
    (id) => drawTree(id), // Focus here / double-click re-roots the diagram.
  );
  renderPersonPanel(personId);
}

function renderPersonPanel(personId: string): void {
  personPanel.textContent = "";
  if (!gedcom) return;
  const data = gedcom; // Narrowed copy: callbacks lose the null narrowing.
  const person = data.individuals[personId];
  if (!person) return;

  const heading = document.createElement("h2");
  heading.textContent = person.name || person.id;
  personPanel.append(heading);

  const dl = document.createElement("dl");
  addDetail(dl, "Sex", person.sex === "U" ? "unknown" : person.sex);
  addDetail(dl, "Born", joinParts(person.birthDate, person.birthPlace));
  addDetail(dl, "Died", joinParts(person.deathDate, person.deathPlace));
  personPanel.append(dl);

  // Family links: parents, spouses, children.
  const childFam = data.families[person.familyAsChild];
  if (childFam) {
    const parents = [childFam.husbandId, childFam.wifeId]
      .filter((id) => id && data.individuals[id])
      .map((id) => data.individuals[id].name || id);
    if (parents.length > 0) {
      personPanel.append(detailHeading("Parents"));
      personPanel.append(detailList(parents));
    }
  }
  for (const famId of person.familiesAsSpouse) {
    const fam = data.families[famId];
    if (!fam) continue;
    const spouseId = fam.husbandId === personId ? fam.wifeId : fam.husbandId;
    const spouse = spouseId ? data.individuals[spouseId] : undefined;
    const links = [
      ...(spouse ? [`Spouse: ${spouse.name || spouse.id}`] : []),
      ...fam.childIds
        .filter((id) => data.individuals[id])
        .map((id) => `Child: ${data.individuals[id].name || id}`),
    ];
    if (links.length > 0) {
      personPanel.append(detailHeading("Family"));
      personPanel.append(detailList(links));
    }
  }

  const focus = document.createElement("button");
  focus.type = "button";
  focus.textContent = "Focus here";
  focus.addEventListener("click", () => drawTree(personId));
  personPanel.append(focus);
}

function addDetail(dl: HTMLDListElement, term: string, value: string): void {
  if (!value) return;
  const dt = document.createElement("dt");
  dt.textContent = term;
  const dd = document.createElement("dd");
  dd.textContent = value;
  dl.append(dt, dd);
}

function joinParts(date: string, place: string): string {
  return [date, place].filter(Boolean).join(", ");
}

function detailHeading(text: string): HTMLElement {
  const h = document.createElement("h3");
  h.textContent = text;
  return h;
}

function detailList(items: string[]): HTMLElement {
  const ul = document.createElement("ul");
  for (const item of items) {
    const li = document.createElement("li");
    li.textContent = item;
    ul.append(li);
  }
  return ul;
}

function renderList(
  placesList: HTMLElement,
  places: MapPlace[],
): void {
  placesList.textContent = "";
  if (places.length === 0) {
    placesList.append(statusLine("No places found in this file.", undefined));
    return;
  }
  for (const place of places) {
    const count = place.occurrences.length;
    const status = place.latLon
      ? `resolved (${place.latLon.lat.toFixed(4)}, ${place.latLon.lon.toFixed(4)})`
      : "unresolved";
    placesList.append(
      statusLine(`${place.place} — ${count} ${count === 1 ? "occurrence" : "occurrences"}`, place.latLon ? "ok" : "warn", status),
    );
  }
}

function statusLine(
  text: string,
  kind: "ok" | "warn" | undefined,
  detail?: string,
): HTMLElement {
  const li = document.createElement("li");
  li.textContent = detail ? `${text} — ${detail}` : text;
  if (kind) li.dataset.status = kind;
  return li;
}