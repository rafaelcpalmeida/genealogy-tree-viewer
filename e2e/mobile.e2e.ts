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

test("tree controls, person links and the legend summary are at least 44px tall", async ({
  page,
}) => {
  // The demo cold-opens on the Tree tab: the mode/zoom buttons, the legend
  // summary and the root's person-panel family links are all live.
  await expect(page.locator("#tree-panel")).toBeVisible();
  for (const sel of [
    "#tree-mode-diagram",
    "#tree-mode-pyramid",
    "#zoom-in",
    "#zoom-out",
    "#tree-legend summary",
    "#person-panel ul button",
    "#person-panel > button",
  ]) {
    const box = await page.locator(sel).first().boundingBox();
    expect(box, sel).not.toBeNull();
    expect(box!.height, sel).toBeGreaterThanOrEqual(44);
  }
});

test("the legend starts collapsed on the phone viewport", async ({
  page,
}) => {
  // The floating legend would cover diagram cards on phones, so it loads
  // collapsed; tapping the summary opens it again.
  await expect(page.locator("#tree-panel")).toBeVisible();
  const legend = page.locator("#tree-legend");
  await expect(legend.locator("ul")).toBeHidden();
  await legend.locator("summary").click();
  await expect(legend.locator("ul")).toBeVisible();
});

test("cold open on the phone viewport is readable and centred on the root", async ({
  page,
}) => {
  // The phone cold open used to fit the whole spine, which made the cards
  // illegible; it now opens at a readable scale (>= 0.75) centred on the
  // root card. The Fit button still gives the overview.
  const scale = await page.evaluate(() => {
    const m = /scale\(([^)]+)\)/.exec(
      document.querySelector("#tree-container svg g")?.getAttribute("transform") ?? "",
    );
    return m ? Number(m[1]) : 1;
  });
  expect(scale).toBeGreaterThanOrEqual(0.75);
  expect(scale).toBeLessThanOrEqual(1);
  // The root card sits fully inside the diagram container.
  const rootInside = await page.evaluate(() => {
    const c = document.querySelector("#tree-container")!.getBoundingClientRect();
    const root = document.querySelector(
      '#tree-container g[role="button"][tabindex="0"]',
    )!;
    const r = root.getBoundingClientRect();
    return (
      r.x >= c.x - 1 &&
      r.y >= c.y - 1 &&
      r.right <= c.right + 1 &&
      r.bottom <= c.bottom + 1
    );
  });
  expect(rootInside).toBe(true);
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