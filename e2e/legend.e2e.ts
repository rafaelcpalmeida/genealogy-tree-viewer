import type { Page } from "@playwright/test";
import { expect, test, waitUntilGeocoded } from "./support";

const VIEWPORT_SEL = "#tree-container svg > g";

/** Open the demo tree at Otto Weber (I33); his spouse Klara gives the
 *  diagram a partner outline and a spouse link to look at. */
async function openOttoTree(page: Page): Promise<void> {
  await page.goto("/");
  await waitUntilGeocoded(page);
  await page.locator("#person-search").fill("Otto Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Otto Weber" })
    .first()
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();
}

test("legend shows its five rows and toggles open and closed", async ({
  page,
}) => {
  await openOttoTree(page);

  const legend = page.locator("#tree-legend");
  await expect(legend).toBeVisible();
  await expect(legend.locator("summary")).toHaveText("Legend");
  // Desktop widths keep the legend open on load (phones collapse it; the
  // mobile e2e covers that side).
  await expect(legend).toHaveAttribute("open", "");
  await expect(legend.locator("li")).toHaveCount(5);
  for (const text of [
    "Root person",
    "Family member",
    "Has spouse",
    "Parent and child",
    "Spouses",
  ]) {
    await expect(legend).toContainText(text);
  }
  await expect(legend.locator(".legend-hint")).toContainText(
    "Drag a person to rearrange",
  );

  // The summary collapses the rows and opens them again.
  await legend.locator("summary").click();
  await expect(legend.locator("ul")).toBeHidden();
  await legend.locator("summary").click();
  await expect(legend.locator("ul")).toBeVisible();
});

test("the search dropdown stacks above the legend", async ({ page }) => {
  await openOttoTree(page);
  // Typing a query opens the dropdown; its stacking order must sit above
  // the floating legend so it never hides under it.
  await page.locator("#person-search").fill("Otto");
  await expect(page.locator("#search-results button").first()).toBeVisible();
  const z = await page.evaluate(() => ({
    dropdown: Number(
      getComputedStyle(document.querySelector("#search-results")!).zIndex,
    ),
    legend: Number(
      getComputedStyle(document.querySelector("#tree-legend")!).zIndex,
    ),
  }));
  expect(z.dropdown).toBeGreaterThan(z.legend);
});

test("legend only takes pointer events on its own card", async ({ page }) => {
  await openOttoTree(page);
  const legend = page.locator("#tree-legend");
  const box = await legend.boundingBox();
  expect(box).not.toBeNull();

  // Panning the diagram next to the legend still pans the canvas.
  const before = await page.locator(VIEWPORT_SEL).getAttribute("transform");
  await page.mouse.move(box!.x - 24, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x - 124, box!.y + box!.height / 2 + 48, {
    steps: 5,
  });
  await page.mouse.up();
  const afterPan = await page.locator(VIEWPORT_SEL).getAttribute("transform");
  expect(afterPan).not.toBe(before);

  // Pressing on the legend card itself must not pan the canvas underneath.
  const beforePress =
    await page.locator(VIEWPORT_SEL).getAttribute("transform");
  const row = await legend.locator("li").first().boundingBox();
  expect(row).not.toBeNull();
  await page.mouse.move(row!.x + row!.width / 2, row!.y + row!.height / 2);
  await page.mouse.down();
  await page.mouse.move(row!.x + 60, row!.y + 60, { steps: 3 });
  await page.mouse.up();
  expect(await page.locator(VIEWPORT_SEL).getAttribute("transform")).toBe(
    beforePress,
  );

  // A node away from the legend still drags normally.
  const rootLoc = page
    .locator('#tree-container g[role="button"][tabindex="0"]')
    .first();
  const rootBox = await rootLoc.boundingBox();
  expect(rootBox).not.toBeNull();
  const posBefore = await rootLoc.getAttribute("transform");
  await page.mouse.move(
    rootBox!.x + rootBox!.width / 2,
    rootBox!.y + rootBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    rootBox!.x + rootBox!.width / 2 + 60,
    rootBox!.y + rootBox!.height / 2,
    { steps: 4 },
  );
  await page.mouse.up();
  await page.waitForTimeout(100); // The redraw is throttled to one frame.
  expect(await rootLoc.getAttribute("transform")).not.toBe(posBefore);
});