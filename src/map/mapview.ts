import L from "leaflet";
import type { PlaceOccurrence } from "./places";

export interface MapPlace {
  place: string;
  latLon: { lat: number; lon: number } | null;
  occurrences: PlaceOccurrence[];
  manual?: boolean;
}

// The map instance survives render calls so marker updates keep the user's
// zoom/pan; only a resetView render (e.g. a newly loaded file) re-fits.
let map: L.Map | null = null;
let markers: L.LayerGroup | null = null;
let viewInitialized = false;

export function renderMap(
  container: HTMLElement,
  places: MapPlace[],
  opts: { resetView?: boolean } = {},
): L.Map {
  if (!map) {
    map = L.map(container);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    markers = L.layerGroup().addTo(map);
  }
  markers!.clearLayers();

  const resolved = places.filter((p) => p.latLon !== null);
  for (const place of resolved) {
    const popup = [
      `<strong>${escapeHtml(place.place)}</strong>`,
      "<ul>" +
        place.occurrences
          .map(
            (o) =>
              `<li>${escapeHtml(o.personName)} — ${o.kind}${
                o.date ? ` (${escapeHtml(o.date)})` : ""
              } <button type="button" data-show-tree="${escapeHtml(o.personId)}">Show tree</button></li>`,
          )
          .join("") +
        "</ul>",
      // shortcut: escaped innerHTML only; names/dates from GEDCOM could contain markup
    ].join("");
    markers!.addLayer(
      L.circleMarker([place.latLon!.lat, place.latLon!.lon], { radius: 6 }).bindPopup(
        popup,
      ),
    );
  }

  if (!viewInitialized || opts.resetView) {
    if (resolved.length > 0) {
      map.fitBounds(
        L.latLngBounds(resolved.map((p) => [p.latLon!.lat, p.latLon!.lon])),
        { padding: [24, 24] },
      );
    } else {
      map.setView([20, 0], 2);
    }
    viewInitialized = true;
  }
  return map;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}