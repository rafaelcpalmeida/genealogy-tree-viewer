import { expect, markerCount, test, waitUntilGeocoded } from "./support";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("the demo tree loads without a file: notice, markers, search and tree", async ({
  page,
}) => {
  await expect(page.locator("#demo-notice")).toBeVisible();
  await waitUntilGeocoded(page);

  // The e2e fixture resolves only Berlin and Paris; the demo's Vienna, Rome
  // and Preßburg rows stay unresolved, which is fine here.
  await expect(markerCount(page)).toHaveCount(2);
  await expect(
    page.locator('#places-list li[data-status="warn"]', {
      hasText: "Preßburg",
    }),
  ).toBeVisible();

  // Search a demo person and open their tree. Grete Berger is the child of
  // the fixture's cousin marriage: root, 4 ancestors, 2 siblings,
  // 2 descendants, and 2 spouses (her husband Rudolf and Heinrich Berger's
  // second wife Sophie).
  await page.locator("#tab-tree").click();
  await page.locator("#person-search").fill("Grete Berger");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Grete Berger" })
    .click();
  await expect(
    page.locator('#tree-container g[role="button"]'),
  ).toHaveCount(11);
  await expect(page.locator("#person-panel h2")).toHaveText("Grete Berger");
});
