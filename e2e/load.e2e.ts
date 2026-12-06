import { expect, test } from "./support";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows the header, the map tab by default, and the file input", async ({
  page,
}) => {
  await expect(page.locator("h1")).toHaveText("Genealogy Tree Viewer");
  await expect(page.locator("#file-input")).toBeAttached();
  await expect(page.locator("#tab-map")).toHaveClass(/active/);
  await expect(page.locator("#map-panel")).toBeVisible();
  await expect(page.locator("#tree-panel")).toBeHidden();
  // The Tree tab stays disabled until a person is selected (map popup or
  // search result).
  await expect(page.locator("#tab-tree")).toBeDisabled();
  await expect(page.locator("#demo-notice")).toBeVisible();
});
