import "leaflet/dist/leaflet.css";
import "./styles.css";
import { demoGed } from "./demo";
import { decodeGedcom } from "./gedcom/decode";
import { parseGedcom, type GedcomData } from "./gedcom";
import { geocodePlace } from "./map/geocode";
import {
  loadPlaceFixes,
  parseCoordinateFix,
  savePlaceFix,
} from "./map/fixes";
import { renderMap, type MapPlace } from "./map/mapview";
import { collectPlaces, groupPlaces } from "./map/places";
import { buildKinship } from "./tree/kinship";
import { createSession, type TreeMode } from "./tree/session";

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
const zoomInBtn = document.querySelector<HTMLButtonElement>("#zoom-in")!;
const zoomOutBtn = document.querySelector<HTMLButtonElement>("#zoom-out")!;
const zoomFitBtn = document.querySelector<HTMLButtonElement>("#zoom-fit")!;
const mapHint = document.querySelector<HTMLElement>("#map-hint")!;
const modeDiagramBtn = document.querySelector<HTMLButtonElement>(
  "#tree-mode-diagram",
)!;
const modePyramidBtn = document.querySelector<HTMLButtonElement>(
  "#tree-mode-pyramid",
)!;
const personPanel = document.querySelector<HTMLElement>("#person-panel")!;
const demoNotice = document.querySelector<HTMLElement>("#demo-notice")!;
const treeLegend = document.querySelector<HTMLDetailsElement>("#tree-legend")!;

// Phones: the floating legend would cover diagram cards, so it starts
// collapsed; desktop keeps it open.
treeLegend.open = !window.matchMedia("(max-width: 720px)").matches;

let gedcom: GedcomData | null = null;
let currentPlaces: MapPlace[] = [];
let currentMap: ReturnType<typeof renderMap> | null = null;
// Counts loadGedcom calls so a stale load (e.g. the startup demo still
// geocoding) cannot redraw over a file the user loaded afterwards.
let loadCount = 0;
// Current tree root and view mode; re-rooting keeps the chosen mode.
let currentRootId: string | null = null;
let treeMode: TreeMode = "diagram";

// One tree session for the panel; drawTree() re-renders it on every
// root/mode change, and the zoom buttons call its real methods.
const treeSession = createSession(treeEl, {
  onSelect: (id) => renderPersonPanel(id),
  onFocus: (id) => drawTree(id), // Focus here / double-click re-roots.
});

// The demo's cold-open root (Thomas Weber's blood line, the tree the core
// stage examined). The tree is the moment: the demo opens on the Tree tab
// instead of waiting for a selection.
const DEMO_ROOT_ID = "I9";

async function loadGedcom(text: string, isDemo = false): Promise<void> {
  const load = ++loadCount;

  gedcom = parseGedcom(text);
  // Clear stale diagrams and search state from a previously loaded file.
  treeSession.destroy();
  personPanel.textContent = "";
  searchInput.value = "";
  searchResults.textContent = "";
  // For user files the Tree tab stays gated on person selection; a new
  // file resets to the map.
  tabTreeBtn.disabled = true;
  currentRootId = null;
  showTab("map");
  // Demo cold open: draw the tree immediately, without waiting for the
  // map's geocoding, so the tree reads cleanly on first open.
  if (isDemo) {
    tabTreeBtn.disabled = false;
    showTab("tree");
    drawTree(DEMO_ROOT_ID);
  }
  const groups = groupPlaces(collectPlaces(gedcom));

  listEl.textContent = "";
  listEl.append(
    statusLine("Geocoding " + groups.length + " places…", undefined),
  );

  // Manual fixes persist across sessions in the browser only; no server.
  const fixes = loadPlaceFixes();
  const places: MapPlace[] = [];
  for (const group of groups) {
    // Demo geocoding yields to user loads: once a newer load took over,
    // stop issuing requests so demo places never queue ahead of real data.
    if (load !== loadCount) break;
    const manual = fixes[group.place];
    places.push({
      place: group.place,
      // A fixed place skips Nominatim entirely.
      latLon: manual ?? (await geocodePlace(group.place, fetch)),
      manual: manual !== undefined,
      occurrences: group.occurrences,
    });
  }

  if (load !== loadCount) return; // A newer load took over; drop stale results.
  redraw(places, true);
}

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  await loadGedcom(decodeGedcom(await file.arrayBuffer()));
  // Hide the notice only once the user file actually loaded.
  demoNotice.hidden = true;
});

// Built-in demo tree: show a visualization before the user picks a file.
void loadGedcom(demoGed, true);

// Tabs
tabMapBtn.addEventListener("click", () => showTab("map"));
tabTreeBtn.addEventListener("click", () => showTab("tree"));

// Zoom buttons: the session's real zoom methods, about the viewport
// centre — the same path the +/− keys take.
zoomInBtn.addEventListener("click", () => treeSession.zoomIn());
zoomOutBtn.addEventListener("click", () => treeSession.zoomOut());
// Fit re-applies the whole-tree fit (the "0" key path) on any width.
zoomFitBtn.addEventListener("click", () => treeSession.fit());

function showTab(tab: "map" | "tree"): void {
  const onMap = tab === "map";
  mapPanel.hidden = !onMap;
  treePanel.hidden = onMap;
  tabMapBtn.classList.toggle("active", onMap);
  tabTreeBtn.classList.toggle("active", !onMap);
}

// Viewport resize: only the Leaflet map needs a size hint — the tree SVG
// scales with its container, so the diagram view is left alone. Debounced.
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (treePanel.hidden) currentMap?.invalidateSize();
  }, 150);
});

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
    button.addEventListener("click", () => {
      // Picking a result closes the dropdown (#search-results hides when empty).
      searchResults.textContent = "";
      openTree(person.id);
      // Mark the opened root as selected, like clicking its card does.
      treeSession.select(person.id);
    });
    li.append(button);
    searchResults.append(li);
  }
  if (matches.length === 0) {
    searchResults.append(statusLine("No matching people.", undefined));
  }
});

// The dropdown also closes on Escape or a click anywhere else, so it never
// stays open over the diagram.
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") searchResults.textContent = "";
});
document.addEventListener("click", (e) => {
  const target = e.target as Node;
  if (!searchResults.contains(target) && target !== searchInput) {
    searchResults.textContent = "";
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
  // Picking a person is what unlocks the Tree tab.
  tabTreeBtn.disabled = false;
  showTab("tree");
  drawTree(personId);
  // Land focus in the diagram so arrow keys work right after selection.
  treeSession.focusRoving();
}

function drawTree(personId: string): void {
  if (!gedcom) return;
  currentRootId = personId;
  // Fill the panel first: the session measures the container, and on
  // phones the panel's height decides how much the diagram gets.
  renderPersonPanel(personId);
  treeSession.render(
    // Diagram mode draws the clean blood-line spine; pyramid mode keeps
    // the whole connected family.
    buildKinship(
      gedcom,
      personId,
      treeMode === "diagram" ? "spine" : "family",
    ),
    gedcom,
    treeMode,
  );
  updateModeButtons();
}

function updateModeButtons(): void {
  modeDiagramBtn.setAttribute("aria-pressed", String(treeMode === "diagram"));
  modePyramidBtn.setAttribute("aria-pressed", String(treeMode === "pyramid"));
}

// View-mode toggle: re-renders the current root in the chosen mode; the
// mode survives re-rooting.
modeDiagramBtn.addEventListener("click", () => setTreeMode("diagram"));
modePyramidBtn.addEventListener("click", () => setTreeMode("pyramid"));

function setTreeMode(mode: TreeMode): void {
  treeMode = mode;
  if (currentRootId) drawTree(currentRootId);
  else updateModeButtons();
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

  // Family links: parents, spouses, children — buttons that open that
  // person's tree (same as "Focus here" on that person).
  const childFam = data.families[person.familyAsChild];
  if (childFam) {
    const parents = [childFam.husbandId, childFam.wifeId]
      .filter((id) => id && data.individuals[id])
      .map((id) => ({
        label: data.individuals[id].name || id,
        id,
      }));
    if (parents.length > 0) {
      personPanel.append(detailHeading("Parents"));
      personPanel.append(detailLinkList(parents));
    }
  }
  for (const famId of person.familiesAsSpouse) {
    const fam = data.families[famId];
    if (!fam) continue;
    const spouseId = fam.husbandId === personId ? fam.wifeId : fam.husbandId;
    const spouse = spouseId ? data.individuals[spouseId] : undefined;
    const links = [
      ...(spouse
        ? [{ label: `Spouse: ${spouse.name || spouse.id}`, id: spouseId! }]
        : []),
      ...fam.childIds
        .filter((id) => data.individuals[id])
        .map((id) => ({
          label: `Child: ${data.individuals[id].name || id}`,
          id,
        })),
    ];
    if (links.length > 0) {
      personPanel.append(detailHeading("Family"));
      personPanel.append(detailLinkList(links));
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

function detailLinkList(items: { label: string; id: string }[]): HTMLElement {
  const ul = document.createElement("ul");
  for (const item of items) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = item.label;
    button.dataset.personId = item.id;
    button.addEventListener("click", () => {
      drawTree(item.id);
      // Mark the new root as selected, like clicking its card does.
      treeSession.select(item.id);
    });
    li.append(button);
    ul.append(li);
  }
  return ul;
}

function redraw(places: MapPlace[] = currentPlaces, resetView = false): void {
  currentPlaces = places;
  // resetView only for a new file; marker updates keep the current view.
  currentMap = renderMap(mapEl, places, { resetView });
  renderList(listEl, places);
  // Blank-map hint: shown once geocoding resolved nothing, hidden again as
  // soon as a marker exists.
  mapHint.hidden = places.some((p) => p.latLon !== null);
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
    placesList.append(
      place.latLon ? placeRow(place) : unresolvedRow(place),
    );
  }
}

function placeRow(place: MapPlace): HTMLElement {
  const count = place.occurrences.length;
  const status = place.manual ? "manual" : "resolved";
  const li = statusLine(
    `${place.place} — ${count} ${count === 1 ? "occurrence" : "occurrences"}`,
    "ok",
  );
  li.dataset.kind = status;
  li.append(
    badge(status),
    metaText(`${place.latLon!.lat.toFixed(4)}, ${place.latLon!.lon.toFixed(4)}`),
  );
  return li;
}

function badge(text: string): HTMLElement {
  const span = document.createElement("span");
  span.className = "badge";
  span.textContent = text;
  return span;
}

function metaText(text: string): HTMLElement {
  const span = document.createElement("span");
  span.className = "row-meta";
  span.textContent = text;
  return span;
}

function unresolvedRow(place: MapPlace): HTMLElement {
  const count = place.occurrences.length;
  const li = document.createElement("li");
  li.dataset.status = "warn";
  li.append(
    statusText(
      `${place.place} — ${count} ${count === 1 ? "occurrence" : "occurrences"}`,
    ),
    badge("unresolved"),
  );

  const form = document.createElement("span");
  form.className = "fix-form";
  form.hidden = true;
  const latInput = document.createElement("input");
  latInput.type = "number";
  latInput.step = "any";
  latInput.setAttribute("aria-label", "Latitude");
  latInput.placeholder = "Latitude";
  const lonInput = document.createElement("input");
  lonInput.type = "number";
  lonInput.step = "any";
  lonInput.setAttribute("aria-label", "Longitude");
  lonInput.placeholder = "Longitude";
  const error = document.createElement("span");
  const saveButton = document.createElement("button");
  saveButton.type = "button";
  saveButton.textContent = "Save";
  form.append(latInput, lonInput, saveButton, error);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.textContent = "Assign coordinates";
  toggle.addEventListener("click", () => {
    form.hidden = !form.hidden;
    if (!form.hidden) latInput.focus();
  });
  saveButton.addEventListener("click", () => {
    const result = parseCoordinateFix(latInput.value, lonInput.value);
    if (!result.ok) {
      error.textContent = result.error;
      return;
    }
    savePlaceFix(place.place, result.fix);
    place.latLon = result.fix;
    place.manual = true;
    redraw();
  });

  li.append(toggle, form);
  return li;
}

function statusText(text: string): HTMLElement {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

function statusLine(
  text: string,
  kind: "ok" | "warn" | undefined,
): HTMLElement {
  const li = document.createElement("li");
  const main = document.createElement("span");
  main.className = "row-main";
  main.textContent = text;
  li.append(main);
  if (kind) li.dataset.status = kind;
  return li;
}