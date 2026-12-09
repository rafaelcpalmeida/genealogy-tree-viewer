import type { Page } from "@playwright/test";
import { expect, test, waitUntilGeocoded } from "./support";

// Phone-sized viewport: the layout must stay usable without redesign.
test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await waitUntilGeocoded(page);
});

test("search input and tab buttons are at least 44px tall", async ({
  page,
}) => {
  const searchBox = await page.locator("#person-search").boundingBox();
  expect(searchBox).not.toBeNull();
  expect(searchBox!.height).toBeGreaterThanOrEqual(44);
  for (const id of ["#tab-map", "#tab-tree"]) {
    const box = await page.locator(id).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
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
  // The demo cold-opens on the Tree tab; switch to the Map first.
  await page.click("#tab-map");
  await expectNoHorizontalScroll(page);

  // The header must stay compact so the panels keep the vertical budget.
  const headerBox = await page.locator(".page-header").boundingBox();
  expect(headerBox).not.toBeNull();
  expect(headerBox!.height).toBeLessThanOrEqual(200);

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

  // The diagram keeps a usable share of the viewport height.
  const viewportHeight = await page.evaluate(() => window.innerHeight);
  const treeBox = await page.locator("#tree-container").boundingBox();
  expect(treeBox).not.toBeNull();
  expect(treeBox!.height).toBeGreaterThanOrEqual(viewportHeight * 0.35);

  const personBox = await page.locator("#person-panel").boundingBox();
  expect(treeBox).not.toBeNull();
  expect(personBox).not.toBeNull();
  expect(personBox!.y).toBeGreaterThanOrEqual(treeBox!.y + treeBox!.height);
});