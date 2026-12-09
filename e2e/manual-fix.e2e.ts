import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import {
  expect,
  markerCount,
  test,
  uploadGedcom,
  waitUntilGeocoded,
  type NominatimLog,
} from "./support";

const FIXTURE = fileURLToPath(new URL("./fixtures/family.ged", import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("a manual fix persists across reload and skips Nominatim", async ({
  page,
  nominatim,
}: {
  page: Page;
  nominatim: NominatimLog;
}) => {
  await uploadGedcom(page, FIXTURE);
  // The startup demo may still be geocoding; wait for the fixture's pass.
  await waitUntilGeocoded(page);
  await expect(markerCount(page)).toHaveCount(2);

  const unknown = page.locator('#places-list li[data-status="warn"]');
  await expect(unknown).toContainText("Xyzoth-9");

  await unknown.getByRole("button", { name: "Assign coordinates" }).click();
  await unknown.getByLabel("Latitude").fill("60");
  await unknown.getByLabel("Longitude").fill("10");
  await unknown.getByRole("button", { name: "Save" }).click();

  // The fix applies immediately: manual status and a third marker.
  await expect(
    page
      .locator('#places-list li[data-status="ok"]')
      .filter({ hasText: "Xyzoth-9" }),
  ).toContainText("manual");
  await expect(markerCount(page)).toHaveCount(3);

  const stored = await page.evaluate(() =>
    localStorage.getItem("gtv-place-fixes"),
  );
  expect(stored).toContain("Xyzoth-9");

  // Reload: the fix is reapplied from localStorage without a new request.
  await page.reload();
  // The demo cold-opens on the Tree tab; the places list lives on the Map.
  await page.click("#tab-map");
  // Let the startup demo finish geocoding first: wait for its "Geocoding…"
  // row (added synchronously at load) to clear, so its queries land in the
  // baseline instead of mixing into the fixture's.
  await expect(
    page.locator("#places-list li", { hasText: "Geocoding" }),
  ).toBeVisible();
  await waitUntilGeocoded(page);
  const queriesBeforeReload = nominatim.queries.length;
  await uploadGedcom(page, FIXTURE);
  await waitUntilGeocoded(page);
  await expect(markerCount(page)).toHaveCount(3);

  await expect(
    page
      .locator('#places-list li[data-status="ok"]')
      .filter({ hasText: "Xyzoth-9" }),
  ).toContainText("manual");
  // Xyzoth-9 was geocoded once (before the fix). After the reload the demo
  // has already cached Berlin and Paris and Xyzoth-9 carries the manual
  // fix, so the fixture upload triggers no new requests at all.
  expect(nominatim.countFor("Xyzoth-9")).toBe(1);
  expect(nominatim.queries.length).toBe(queriesBeforeReload);
});
