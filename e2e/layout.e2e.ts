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

test("resize leaves the tree transform alone (the SVG scales with its container)", async ({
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

  // The debounced resize listener no longer re-fits the tree; only the
  // Leaflet map needs a size hint.
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.waitForTimeout(400); // Longer than the 150ms resize debounce.
  expect(await transformOf()).toBe(before);

  // Node count is unchanged: nothing was re-laid out.
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(
    7,
  );
});
test("tree diagram text is not selectable while the person panel stays selectable", async ({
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

  const selects = await page.evaluate(() => ({
    svg: getComputedStyle(
      document.querySelector("#tree-container svg")!,
    ).userSelect,
    panel: getComputedStyle(document.querySelector("#person-panel")!)
      .userSelect,
  }));
  expect(selects.svg).toBe("none");
  expect(selects.panel).toBe("auto");
});
