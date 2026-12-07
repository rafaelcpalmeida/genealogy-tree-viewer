import { expect, test, waitUntilGeocoded } from "./support";

test("pyramid toggle shows the whole connected family and back restores the diagram", async ({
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

  // Switch to Pyramid: the whole connected family of I36 — ancestors in
  // ahnentafel rows above the root, everyone else below. I36's component is
  // 22 people: the 6 ancestors (I33/I34; I9/I5; I1/I2), the root, his sister
  // Klara Weber (I35) and the 14 relatives around his grandmother Elisabeth
  // Berger's side (I6, I10, I13, I14, I15, I16, I17, I21, I22, I23, I27, I28,
  // I29, I37).
  await page.locator("#tree-mode-pyramid").click();
  await expect(page.locator("#tree-mode-pyramid")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#tree-mode-diagram")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(cards).toHaveCount(22);
  // Known ancestor cards are present above the root.
  await expect(
    cards.filter({ hasText: "Klara Schneider" }),
  ).toHaveCount(1);
  await expect(
    cards.filter({ hasText: "Elisabeth Berger" }),
  ).toHaveCount(1);
  // Known non-ancestors are part of the pyramid too: the in-law relative
  // Grete Berger (I17) and the sister Klara Weber (I35, b. 1938 — the demo
  // has two Klara Webers, so match on her birth years).
  await expect(cards.filter({ hasText: "Grete Berger" })).toHaveCount(1);
  await expect(
    cards.filter({ hasText: "1938–2022" }),
  ).toHaveCount(1);
  // The pyramid keeps family hulls out, but spouse links stay.
  await expect(page.locator("#tree-container [data-family-hull]")).toHaveCount(0);
  await expect(
    page.locator('#tree-container line[stroke-dasharray="6 4"]'),
  ).not.toHaveCount(0);

  // Switch back to Diagram: the whole-family diagram is restored.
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
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(22);

  // Re-root on his father Otto Weber (I33) via the person panel's Parents
  // link; the pyramid mode must survive and show I33's whole connected
  // family — the same 22 people, including the in-law Grete Berger.
  await page
    .locator("#person-panel ul button")
    .filter({ hasText: "Otto Weber" })
    .click();
  await expect(page.locator("#person-panel h2")).toHaveText("Otto Weber");
  await expect(page.locator("#tree-mode-pyramid")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator('#tree-container g[role="button"]')).toHaveCount(22);
  await expect(
    page
      .locator('#tree-container g[role="button"]')
      .filter({ hasText: "Grete Berger" }),
  ).toHaveCount(1);
});
