import type { Page } from "@playwright/test";
import { expect, test, waitUntilGeocoded } from "./support";

// Phone-sized viewport: the layout must stay usable without redesign.
test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await waitUntilGeocoded(page);
});

/** No horizontal scrolling: content fits the viewport width. */
async function expectNoHorizontalScroll(page: Page) {
  const scrollWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  const innerWidth = await page.evaluate(() => window.innerWidth);
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

test("map tab: no horizontal scroll and places list below the map", async ({
  page,
}) => {
  await expectNoHorizontalScroll(page);

  const mapBox = await page.locator("#map").boundingBox();
  const asideBox = await page.locator("#map-panel aside").boundingBox();
  expect(mapBox).not.toBeNull();
  expect(asideBox).not.toBeNull();
  // The side panel sits below the map, not beside it.
  expect(asideBox!.y).toBeGreaterThanOrEqual(mapBox!.y + mapBox!.height);
});

test("tree tab: no horizontal scroll and person panel below the tree", async ({
  page,
}) => {
  // The Tree tab unlocks by picking a person, same flow as the demo test.
  await page.locator("#person-search").fill("Grete Berger");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Grete Berger" })
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();

  await expectNoHorizontalScroll(page);

  const treeBox = await page.locator("#tree-container").boundingBox();
  const personBox = await page.locator("#person-panel").boundingBox();
  expect(treeBox).not.toBeNull();
  expect(personBox).not.toBeNull();
  expect(personBox!.y).toBeGreaterThanOrEqual(treeBox!.y + treeBox!.height);
});