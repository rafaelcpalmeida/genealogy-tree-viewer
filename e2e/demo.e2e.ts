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
  // and Preßburg rows stay unresolved, which is fine here. The places list
  // lives on the Map tab; the demo cold-opens on the Tree.
  await page.click("#tab-map");
  await expect(markerCount(page)).toHaveCount(2);
  await expect(
    page.locator('#places-list li[data-status="warn"]', {
      hasText: "Preßburg",
    }),
  ).toBeVisible();

  // The demo cold-opens on the Tree tab with the demo tree (Thomas Weber's
  // blood line, 13 nodes) already drawn. Picking a person from the toolbar
  // search re-roots it. Diagram mode is the clean blood-line spine: Grete
  // Berger's root, 4 ancestors (I6, I10 and I6's parents I1/I2), 4 siblings
  // (I16/I37 plus the half-siblings I21/I22 from her father's second
  // marriage), 2 descendants (I27/I28) and 2 spouses (I14 and I13).
  // In-laws and cousins are not drawn; the pyramid view keeps them.
  await expect(page.locator("#tab-tree")).toBeEnabled();
  await expect(
    page.locator('#tree-container g[role="button"]'),
  ).toHaveCount(13);
  await page.locator("#person-search").fill("Grete Berger");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Grete Berger" })
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();
  await expect(
    page.locator('#tree-container g[role="button"]'),
  ).toHaveCount(13);
  await expect(page.locator("#person-panel h2")).toHaveText("Grete Berger");
});

test("picking a search result closes the dropdown", async ({ page }) => {
  await page.locator("#person-search").fill("Grete Berger");
  await expect(page.locator("#search-results button")).toHaveCount(1);
  await page
    .locator("#search-results button")
    .filter({ hasText: "Grete Berger" })
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();
  // The result list empties, and the empty list hides over the diagram.
  await expect(page.locator("#search-results")).toBeHidden();
  // Typing again rebuilds the list as usual.
  await page.locator("#person-search").fill("Otto");
  await expect(
    page.locator("#search-results button").first(),
  ).toBeVisible();
});

test("partnered people get a mauve outline, the root does not", async ({
  page,
}) => {
  await waitUntilGeocoded(page);

  // Open the demo tree at I36 (Thomas Weber). His parents Otto Weber (I33)
  // and Klara Schneider (I34) are blood relatives and each other's partners.
  // The demo has two Thomas Webers (I9 and I36); the search lists them in
  // id order, and I36 is the second.
  await page.locator("#person-search").fill("Thomas Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Thomas Weber" })
    .nth(1)
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();

  // At least one partner outline exists, and it is on Otto Weber's card…
  await expect(
    page.locator('#tree-container [data-partner-outline]').first(),
  ).toBeVisible();
  const cards = page.locator('#tree-container g[role="button"]');
  await expect(
    cards.filter({ hasText: "Otto Weber" }).locator("[data-partner-outline]"),
  ).toHaveCount(1);
  // …while the root card (I36, born 1941) has none. The name filter alone
  // would also match his ancestor Thomas Weber (I9), who has a partner.
  await expect(
    cards
      .filter({ hasText: "Thomas Weber" })
      .filter({ hasText: "1941–2017" })
      .locator("[data-partner-outline]"),
  ).toHaveCount(0);
});

test("family links in the person panel open that person's tree", async ({
  page,
}) => {
  await waitUntilGeocoded(page);

  // Open the demo tree at Otto Weber (I33), the father of Thomas Weber
  // (I36). His panel lists his parents and his family (spouse and children).
  await page.locator("#person-search").fill("Otto Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Otto Weber" })
    .first()
    .click();
  await expect(page.locator("#person-panel h2")).toHaveText("Otto Weber");

  // The "Child: Thomas Weber" link re-roots the diagram on I36, and the
  // panel heading follows the new person.
  await page
    .locator("#person-panel ul button")
    .filter({ hasText: "Child: Thomas Weber" })
    .click();
  await expect(page.locator("#person-panel h2")).toHaveText("Thomas Weber");
  // The diagram re-rooted on I36: the node that starts in the tab order is
  // the new root.
  const rootLabel = await page.evaluate(
    () =>
      document
        .querySelector('#tree-container g[tabindex="0"]')
        ?.getAttribute("aria-label"),
  );
  expect(rootLabel).toContain("Thomas Weber");
  expect(rootLabel).toContain("root");
});

test("the demo notice hides after a user file loads", async ({ page }) => {
  await expect(page.locator("#demo-notice")).toBeVisible();
  await uploadGedcom(page, FIXTURE);
  await waitUntilGeocoded(page);
  await expect(page.locator("#demo-notice")).toBeHidden();
});

test("family buses get end caps so neighbouring families read apart", async ({
  page,
}) => {
  await waitUntilGeocoded(page);

  // Open the demo tree at Heinrich Berger (I6): his two families (F4 and
  // F7) route children through two separate buses, staggered in height.
  await page.locator("#person-search").fill("Heinrich Berger");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Heinrich Berger" })
    .first()
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();

  // Every bus gets exactly two end caps; the bus horizontals are the only
  // horizontal edge lines (stubs and drops are vertical).
  const counts = await page.evaluate(() => {
    const caps = document.querySelectorAll(
      '#tree-container [data-bus-cap="true"]',
    ).length;
    const edges = [
      ...document.querySelectorAll('#tree-container line[stroke="#c8bfae"]'),
    ];
    const buses = edges.filter(
      (l) => l.getAttribute("y1") === l.getAttribute("y2"),
    ).length;
    return { caps, buses };
  });
  expect(counts.buses).toBeGreaterThanOrEqual(2);
  expect(counts.caps).toBeGreaterThanOrEqual(2);
  expect(counts.caps).toBe(counts.buses * 2);
});

test("family buses stagger in height so neighbouring spans never merge", async ({
  page,
}) => {
  await waitUntilGeocoded(page);

  // Open the demo tree at Heinrich Berger (I6), whose families route
  // children through buses with close-by spans.
  await page.locator("#person-search").fill("Heinrich Berger");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Heinrich Berger" })
    .first()
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();

  const result = await page.evaluate(() => {
    const caps = document.querySelectorAll(
      '#tree-container [data-bus-cap="true"]',
    ).length;
    // Horizontal bus lines: the only horizontal #c8bfae lines (stubs and
    // drops are vertical; spouse links use another stroke).
    const segments = [
      ...document.querySelectorAll('#tree-container line[stroke="#c8bfae"]'),
    ]
      .filter((l) => l.getAttribute("y1") === l.getAttribute("y2"))
      .map((l) => ({
        y: Number(l.getAttribute("y1")),
        x1: Math.min(
          Number(l.getAttribute("x1")),
          Number(l.getAttribute("x2")),
        ),
        x2: Math.max(
          Number(l.getAttribute("x1")),
          Number(l.getAttribute("x2")),
        ),
      }));
    // Two segments at the same y whose x ranges overlap read as one
    // continuous line; the stagger must prevent that.
    let merged = 0;
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const a = segments[i];
        const b = segments[j];
        if (a.y === b.y && a.x1 < b.x2 && b.x1 < a.x2) merged++;
      }
    }
    return { caps, count: segments.length, merged };
  });

  expect(result.count).toBeGreaterThanOrEqual(2);
  expect(result.merged).toBe(0);
  expect(result.caps).toBe(result.count * 2);
});

test("pyramid-mode family buses stagger too, across both blocks", async ({
  page,
}) => {
  await waitUntilGeocoded(page);

  // Open the demo tree at Thomas Weber (I36) and switch to the pyramid:
  // his ancestors route through buses between the ancestor blocks and the
  // bottom block, and the stagger must apply there as well.
  await page.locator("#person-search").fill("Thomas Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Thomas Weber" })
    .nth(1)
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();
  await page.locator("#tree-mode-pyramid").click();

  const result = await page.evaluate(() => {
    const caps = document.querySelectorAll(
      '#tree-container [data-bus-cap="true"]',
    ).length;
    const segments = [
      ...document.querySelectorAll('#tree-container line[stroke="#c8bfae"]'),
    ]
      .filter((l) => l.getAttribute("y1") === l.getAttribute("y2"))
      .map((l) => ({
        y: Number(l.getAttribute("y1")),
        x1: Math.min(
          Number(l.getAttribute("x1")),
          Number(l.getAttribute("x2")),
        ),
        x2: Math.max(
          Number(l.getAttribute("x1")),
          Number(l.getAttribute("x2")),
        ),
      }));
    let merged = 0;
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const a = segments[i];
        const b = segments[j];
        if (a.y === b.y && a.x1 < b.x2 && b.x1 < a.x2) merged++;
      }
    }
    return { caps, count: segments.length, merged };
  });

  expect(result.count).toBeGreaterThanOrEqual(2);
  expect(result.merged).toBe(0);
  expect(result.caps).toBe(result.count * 2);
});
