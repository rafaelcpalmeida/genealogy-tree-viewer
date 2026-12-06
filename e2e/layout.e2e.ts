import { fileURLToPath } from "node:url";
import { expect, test, uploadGedcom, waitUntilGeocoded } from "./support";

const FIXTURE = fileURLToPath(new URL("./fixtures/family.ged", import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("tree SVG fills at least 60% of the viewport height", async ({
  page,
}) => {
  await uploadGedcom(page, FIXTURE);
  await waitUntilGeocoded(page);
  await page.locator("#person-search").fill("Karl");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Karl Müller" })
    .click();
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(
    7,
  );

  const ratio = await page.evaluate(() => {
    const svg = document.querySelector("#tree-container svg")!;
    return svg.getBoundingClientRect().height / window.innerHeight;
  });
  expect(ratio).toBeGreaterThanOrEqual(0.6);
});

test("resize re-fits the tree view without re-laying out the diagram", async ({
  page,
}) => {
  await uploadGedcom(page, FIXTURE);
  await waitUntilGeocoded(page);
  await page.locator("#person-search").fill("Karl");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Karl Müller" })
    .click();
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(
    7,
  );

  const transformOf = () =>
    page.evaluate(
      () =>
        document
          .querySelector("#tree-container svg > g")!
          .getAttribute("transform"),
    );
  const before = await transformOf();

  // The debounced resize listener re-fits the viewport to the new size.
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect
    .poll(transformOf, { timeout: 5_000 })
    .not.toBe(before);

  // Node count is unchanged: the diagram was not re-laid out.
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(
    7,
  );
});