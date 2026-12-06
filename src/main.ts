import "leaflet/dist/leaflet.css";
import { parseGedcom } from "./gedcom";
import { geocodePlace } from "./map/geocode";
import { renderMap, type MapPlace } from "./map/mapview";
import { collectPlaces, groupPlaces } from "./map/places";

document.title = "Genealogy Tree Viewer";

const fileInput = document.querySelector<HTMLInputElement>("#file-input")!;
const mapEl = document.querySelector<HTMLElement>("#map")!;
const listEl = document.querySelector<HTMLElement>("#places-list")!;

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  const data = parseGedcom(await file.text());
  const groups = groupPlaces(collectPlaces(data));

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

function renderList(
  listEl: HTMLElement,
  places: MapPlace[],
): void {
  listEl.textContent = "";
  if (places.length === 0) {
    listEl.append(statusLine("No places found in this file.", undefined));
    return;
  }
  for (const place of places) {
    const count = place.occurrences.length;
    const status = place.latLon
      ? `resolved (${place.latLon.lat.toFixed(4)}, ${place.latLon.lon.toFixed(4)})`
      : "unresolved";
    listEl.append(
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