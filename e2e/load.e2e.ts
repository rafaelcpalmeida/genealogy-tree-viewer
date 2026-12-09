import { expect, test } from "./support";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows the header, the tree tab by default with the demo tree, and the file input", async ({
  page,
}) => {
  await expect(page.locator("h1")).toHaveText("Genealogy Tree Viewer");
  await expect(page.locator("#file-input")).toBeAttached();
  // The demo cold-opens on the Tree tab: the tree reading clean on first
  // open is the moment, so no selection is needed to unlock it.
  await expect(page.locator("#tab-tree")).toHaveClass(/active/);
  await expect(page.locator("#tab-tree")).toBeEnabled();
  await expect(page.locator("#tree-panel")).toBeVisible();
  await expect(page.locator("#map-panel")).toBeHidden();
  await expect(page.locator("#demo-notice")).toBeVisible();
  // The demo tree (Thomas Weber's blood line) is drawn right away, without
  // waiting for the map's geocoding.
  await expect(
    page.locator('#tree-container g[role="button"]'),
  ).toHaveCount(13);
  await expect(page.locator("#person-panel h2")).toHaveText("Thomas Weber");
});
