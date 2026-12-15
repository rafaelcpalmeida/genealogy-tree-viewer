import { fileURLToPath } from "node:url";
import { expect, test, uploadGedcom, waitUntilGeocoded } from "./support";

const FIXTURE = fileURLToPath(new URL("./fixtures/family.ged", import.meta.url));

/** Scale parsed out of the tree viewport's transform attribute. */
async function treeScale(page: import("@playwright/test").Page): Promise<number> {
  const transform = await page.evaluate(
    () =>
      document
        .querySelector("#tree-container svg > g")!
        .getAttribute("transform")!,
  );
  return Number(/scale\(([\d.]+)\)/.exec(transform)![1]);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await uploadGedcom(page, FIXTURE);
  await waitUntilGeocoded(page);
  await page.locator("#person-search").fill("Karl");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Karl Müller" })
    .click();
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(7);
});

test("zoom-in button grows the tree transform scale", async ({ page }) => {
  const before = await treeScale(page);
  await page.locator("#zoom-in").click();
  expect(await treeScale(page)).toBeGreaterThan(before);
});

test("zoom-out button shrinks the tree transform scale", async ({ page }) => {
  const before = await treeScale(page);
  await page.locator("#zoom-out").click();
  expect(await treeScale(page)).toBeLessThan(before);
});

test("Fit button zooms the tree back out to the whole-tree fit", async ({
  page,
}) => {
  // The cold open already fits the tree; zooming in and then pressing Fit
  // must return to a smaller scale than the zoomed-in view.
  const opened = await treeScale(page);
  await page.locator("#zoom-in").click();
  await page.locator("#zoom-in").click();
  const zoomed = await treeScale(page);
  expect(zoomed).toBeGreaterThan(opened);
  await page.locator("#zoom-fit").click();
  const fitted = await treeScale(page);
  expect(fitted).toBeLessThan(zoomed);
  // Fitting twice is stable: the whole tree stays in view, no row cut.
  await page.locator("#zoom-fit").click();
  expect(await treeScale(page)).toBeCloseTo(fitted, 6);
});