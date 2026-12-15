import { fileURLToPath } from "node:url";
import {
  expect,
  markerCount,
  test,
  uploadGedcom,
  waitUntilGeocoded,
} from "./support";

const FIXTURE = fileURLToPath(new URL("./fixtures/family.ged", import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("resolved places get markers and the side list shows statuses", async ({
  page,
}) => {
  await uploadGedcom(page, FIXTURE);
  await waitUntilGeocoded(page);

  // Berlin and Paris are the only known places in the fixture.
  await expect(markerCount(page)).toHaveCount(2);
  // Markers exist, so the blank-map hint stays hidden.
  await expect(page.locator("#map-hint")).toBeHidden();

  const list = page.locator("#places-list li");
  await expect(list).toHaveCount(3);
  await expect(list.filter({ hasText: "Berlin" })).toHaveAttribute(
    "data-status",
    "ok",
  );
  await expect(list.filter({ hasText: "Paris" })).toHaveAttribute(
    "data-status",
    "ok",
  );
  const unknown = list.filter({ hasText: "Xyzoth-9" });
  await expect(unknown).toHaveAttribute("data-status", "warn");
  await expect(unknown).toContainText("unresolved");
});

test("the map hint shows when geocoding resolves nothing", async ({
  page,
}) => {
  // Every Nominatim lookup returns no results. Reload so the demo's cold
  // geocoding also runs against the override (a fresh module cache): the
  // geocoding attempt finishes with zero resolved places.
  await page.route("**nominatim.openstreetmap.org/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "[]",
    }),
  );
  await page.reload();
  await waitUntilGeocoded(page);
  // The demo cold-opens on the Tree tab; the hint lives on the map.
  await page.click("#tab-map");
  await expect(markerCount(page)).toHaveCount(0);
  await expect(page.locator("#map-hint")).toBeVisible();
  await expect(page.locator("#map-hint")).toContainText(
    "No places resolved — tiles and geocoding need network.",
  );
});