import { fileURLToPath } from "node:url";
import {
  expect,
  markerCount,
  test,
  uploadGedcom,
  waitUntilGeocoded,
} from "./support";

const FIXTURE = fileURLToPath(
  new URL("./fixtures/family.ged", import.meta.url),
);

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

  // The Tree tab starts disabled; picking a person from the toolbar search
  // enables it and opens the tree. Grete Berger is one of the cousins in the
  // fixture's cousin marriage — her child with her cousin is I27: root,
  // 4 ancestors, 2 siblings, 2 descendants, and 2 spouses (her husband
  // Rudolf and Heinrich Berger's second wife Sophie).
  await expect(page.locator("#tab-tree")).toBeDisabled();
  await page.locator("#person-search").fill("Grete Berger");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Grete Berger" })
    .click();
  await expect(page.locator("#tab-tree")).toBeEnabled();
  await expect(page.locator("#tree-panel")).toBeVisible();
  await expect(
    page.locator('#tree-container g[role="button"]'),
  ).toHaveCount(11);
  await expect(page.locator("#person-panel h2")).toHaveText("Grete Berger");
});

test("the demo notice hides after a user file loads", async ({ page }) => {
  await expect(page.locator("#demo-notice")).toBeVisible();
  await uploadGedcom(page, FIXTURE);
  await waitUntilGeocoded(page);
  await expect(page.locator("#demo-notice")).toBeHidden();
});
