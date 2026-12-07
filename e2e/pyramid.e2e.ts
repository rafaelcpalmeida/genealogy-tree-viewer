import { expect, test, waitUntilGeocoded } from "./support";

test("pyramid toggle shows ancestors only and back restores the diagram", async ({
  page,
}) => {
  await page.goto("/");
  await waitUntilGeocoded(page);

  // Open the demo tree at Thomas Weber (I36), the second Thomas Weber in
  // the search results (I9 is his ancestor with the same name).
  await page.locator("#person-search").fill("Thomas Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Thomas Weber" })
    .nth(1)
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();
  await expect(page.locator("#tree-mode-diagram")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#tree-mode-pyramid")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  const cards = page.locator('#tree-container g[role="button"]');
  const diagramCount = await cards.count();
  expect(diagramCount).toBeGreaterThan(7);

  // Switch to Pyramid: only the root and its ancestors are drawn. I36's
  // pyramid is 7 people: I36; parents I33/I34; paternal grandparents I9/I5
  // (I34 and I9 have no parents in the demo, so those slots stay empty);
  // and I5's parents I1/I2.
  await page.locator("#tree-mode-pyramid").click();
  await expect(page.locator("#tree-mode-pyramid")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#tree-mode-diagram")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(cards).toHaveCount(7);
  // Known ancestor cards are present.
  await expect(
    cards.filter({ hasText: "Klara Schneider" }),
  ).toHaveCount(1);
  await expect(
    cards.filter({ hasText: "Elisabeth Berger" }),
  ).toHaveCount(1);
  // No spouse links or family hulls in pyramid mode.
  await expect(page.locator("#tree-container [data-family-hull]")).toHaveCount(0);
  await expect(
    page.locator('#tree-container line[stroke-dasharray="6 4"]'),
  ).toHaveCount(0);

  // Switch back to Diagram: the whole-family diagram is restored, including
  // his sister Klara Weber (I35, b. 1938), who is not an ancestor. The demo
  // has two Klara Webers, so match on her birth years.
  await page.locator("#tree-mode-diagram").click();
  await expect(cards).toHaveCount(diagramCount);
  await expect(
    cards.filter({ hasText: "1938–2022" }),
  ).toHaveCount(1);
});

test("re-rooting keeps the chosen pyramid mode", async ({ page }) => {
  await page.goto("/");
  await waitUntilGeocoded(page);

  await page.locator("#person-search").fill("Thomas Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Thomas Weber" })
    .nth(1)
    .click();
  await page.locator("#tree-mode-pyramid").click();
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(7);

  // Re-root on his father Otto Weber (I33) via the person panel's Parents
  // link; the pyramid mode must survive.
  await page
    .locator("#person-panel ul button")
    .filter({ hasText: "Otto Weber" })
    .click();
  await expect(page.locator("#person-panel h2")).toHaveText("Otto Weber");
  await expect(page.locator("#tree-mode-pyramid")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // I33's pyramid: I33; parents I9/I5; I5's parents I1/I2 (I9 has no
  // parents in the demo) = 5.
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(5);
});