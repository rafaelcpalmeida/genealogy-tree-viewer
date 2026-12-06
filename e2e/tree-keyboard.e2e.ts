import { fileURLToPath } from "node:url";
import { expect, markerCount, test, uploadGedcom, waitUntilGeocoded } from "./support";

const FIXTURE = fileURLToPath(new URL("./fixtures/family.ged", import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("tree keyboard navigation: roving tabindex, focus pan, Enter select", async ({
  page,
}) => {
  await uploadGedcom(page, FIXTURE);
  // The startup demo may still be geocoding; wait for the fixture's pass.
  await waitUntilGeocoded(page);
  await expect(markerCount(page)).toHaveCount(2);

  // The search lives in the toolbar; picking a result unlocks and opens
  // the tree tab.
  await page.locator("#person-search").fill("Karl");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Karl Müller" })
    .click();

  // Karl's kinship: root, two parents, two siblings, one child, one spouse.
  const nodes = page.locator('#tree-container g[role="button"]');
  await expect(nodes).toHaveCount(7);

  // Selecting a person lands keyboard focus on the tree's root node.
  const focusedLabel = await page.evaluate(
    () => document.activeElement?.getAttribute("aria-label"),
  );
  expect(focusedLabel).toContain("Karl Müller");

  // ArrowRight moves to the next node in the same generation (spouse Lisa).
  await page.keyboard.press("ArrowRight");
  const nextLabel = await page.evaluate(
    () => document.activeElement?.getAttribute("aria-label"),
  );
  expect(nextLabel).toContain("Lisa Weber");
  expect(nextLabel).not.toBe(focusedLabel);

  // The focused node is kept fully visible inside the diagram viewport.
  const visible = await page.evaluate(() => {
    const svg = document.querySelector("#tree-container svg")!;
    const node = document.activeElement as SVGGraphicsElement;
    const s = svg.getBoundingClientRect();
    const n = node.getBoundingClientRect();
    return (
      n.left >= s.left - 1 &&
      n.right <= s.right + 1 &&
      n.top >= s.top - 1 &&
      n.bottom <= s.bottom + 1
    );
  });
  expect(visible).toBe(true);

  // Enter selects: the person panel shows the name and the node is pressed.
  await page.keyboard.press("Enter");
  await expect(page.locator("#person-panel h2")).toHaveText("Lisa Weber");
  const pressed = page.locator('#tree-container g[aria-pressed="true"]');
  await expect(pressed).toHaveCount(1);
  expect(await pressed.getAttribute("aria-label")).toContain("Lisa Weber");
});

test("family-group hulls render in the tree SVG", async ({ page }) => {
  await uploadGedcom(page, FIXTURE);
  // The startup demo may still be geocoding; wait for the fixture's pass.
  await waitUntilGeocoded(page);
  await page.locator("#person-search").fill("Karl");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Karl Müller" })
    .click();
  await expect(
    page.locator('#tree-container g[role="button"]'),
  ).toHaveCount(7);
  // Karl's kinship has two family groups: the Johann+Maria couple (Karl is
  // their child) and the Karl+Lisa couple (Hans is their child). The lone
  // siblings Emma and Otto get no hull.
  await expect(
    page.locator('#tree-container rect[data-family-hull="true"]'),
  ).toHaveCount(2);
});