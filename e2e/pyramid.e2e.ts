import { expect, test, waitUntilGeocoded } from "./support";

test("pyramid toggle shows the whole family in two blocks and back restores the spine", async ({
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
  // Diagram mode is the clean blood-line spine: I36, his parents I33/I34,
  // his grandparents I9/I5 and the shared great-grandparents I1/I2, plus
  // his sister I35. The cousin branches stay out.
  await expect(cards).toHaveCount(8);

  // Switch to Pyramid: the whole connected family in two blocks — the
  // ahnentafel ancestor rows above, and the root plus every non-ancestor
  // member below. I36's family component is 22 people, including his
  // cousin Grete Berger (I17) reached through his father's line.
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
  await expect(
    cards.filter({ hasText: "Grete Berger" }),
  ).toHaveCount(1);
  // His sister Klara Weber (I35, b. 1938); the demo has two Klara Webers,
  // so match on her birth years.
  await expect(
    cards.filter({ hasText: "1938–2022" }),
  ).toHaveCount(1);
  // The family view draws spouse links; hulls are gone everywhere.
  await expect(
    page.locator('#tree-container line[stroke-dasharray="6 4"]'),
  ).not.toHaveCount(0);
  await expect(page.locator("#tree-container [data-family-hull]")).toHaveCount(0);

  // Switch back to Diagram: the spine is restored.
  await page.locator("#tree-mode-diagram").click();
  await expect(cards).toHaveCount(8);
});

test("the spine diagram drops in-laws the pyramid keeps", async ({ page }) => {
  await page.goto("/");
  await waitUntilGeocoded(page);

  // Open the demo tree at Klara Weber (I27, b. 1935). The demo has two Klara
  // Webers and the search lists them in id order, so I27 is the first.
  await page.locator("#person-search").fill("Klara Weber");
  await page.locator("#search-results button").first().click();
  await expect(page.locator("#tree-panel")).toBeVisible();
  const cards = page.locator('#tree-container g[role="button"]');

  // The spine at I27: 11 blood-line cards. Klara Schneider (I34) is the
  // wife of I27's father's brother — a collateral in-law — so the spine
  // diagram must not show her.
  await expect(cards).toHaveCount(11);
  await expect(cards.filter({ hasText: "Klara Schneider" })).toHaveCount(0);

  // The pyramid keeps the whole connected family, in-laws included.
  await page.locator("#tree-mode-pyramid").click();
  await expect(cards).toHaveCount(22);
  await expect(
    cards.filter({ hasText: "Klara Schneider" }),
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
  // link; the pyramid mode must survive. I33's connected family is also 22.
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
});
