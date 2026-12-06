import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import {
  expect,
  markerCount,
  test,
  uploadGedcom,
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
  const queriesBeforeReload = nominatim.queries.length;
  await uploadGedcom(page, FIXTURE);
  await expect(markerCount(page)).toHaveCount(3);

  await expect(
    page
      .locator('#places-list li[data-status="ok"]')
      .filter({ hasText: "Xyzoth-9" }),
  ).toContainText("manual");
  // Xyzoth-9 was geocoded once (before the fix); after the reload only
  // Berlin and Paris are requested again.
  expect(nominatim.countFor("Xyzoth-9")).toBe(1);
  expect(nominatim.queries.length).toBe(queriesBeforeReload + 2);
});