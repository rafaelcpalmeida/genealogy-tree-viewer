import { test as base, expect, type Page } from "@playwright/test";

// 1x1 transparent PNG: tile requests are fulfilled locally so the map never
// touches the network.
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

// Deterministic geocoding results for the fixture's known places.
const KNOWN_PLACES: Record<string, { lat: string; lon: string }> = {
  Berlin: { lat: "52.5200", lon: "13.4050" },
  Paris: { lat: "48.8566", lon: "2.3522" },
};

export interface NominatimLog {
  /** Every Nominatim query the app made, in order. */
  queries: string[];
  countFor(place: string): number;
}

/**
 * Test with Nominatim and tile requests intercepted before the page loads.
 * The fixture is automatic so no test can hit the network; the `nominatim`
 * fixture exposes the query log for assertions.
 */
export const test = base.extend<{ nominatim: NominatimLog }>({
  nominatim: [async ({ page }, use) => {
    const queries: string[] = [];
    await page.route("**nominatim.openstreetmap.org/**", async (route) => {
      const q = new URL(route.request().url()).searchParams.get("q") ?? "";
      queries.push(q);
      const hit = KNOWN_PLACES[q];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(hit ? [{ lat: hit.lat, lon: hit.lon }] : []),
      });
    });
    await page.route("**tile.openstreetmap.org/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "image/png",
        body: PNG_1PX,
      }),
    );
    await use({
      queries,
      countFor: (place) => queries.filter((q) => q === place).length,
    });
  }, { auto: true }],
});

export { expect };

/** Upload a GEDCOM file through the app's file input. */
export async function uploadGedcom(page: Page, file: string): Promise<void> {
  await page.setInputFiles("#file-input", file);
}

/** Number of Leaflet circle markers currently on the map. */
export function markerCount(page: Page) {
  return page.locator("#map path.leaflet-interactive");
}

/** Wait until the places list has finished geocoding (no "Geocoding…" row). */
export async function waitUntilGeocoded(page: Page): Promise<void> {
  await expect(
    page.locator("#places-list li", { hasText: "Geocoding" }),
  ).toHaveCount(0, { timeout: 20_000 });
}