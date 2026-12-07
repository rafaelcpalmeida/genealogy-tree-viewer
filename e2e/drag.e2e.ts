import type { Page } from "@playwright/test";
import { expect, test, waitUntilGeocoded } from "./support";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

interface TreeState {
  /** Root card position in world units. */
  x: number;
  y: number;
  /** Viewport pan/zoom transform; must stay untouched by a node drag. */
  viewport: string | null;
  /** Spouse link endpoints in world units. */
  spouse: { x1: number; y1: number; x2: number; y2: number }[];
}

function readTree(page: Page): Promise<TreeState> {
  return page.evaluate(() => {
    const g = document.querySelector(
      '#tree-container g[role="button"][tabindex="0"]',
    )!;
    const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
      g.getAttribute("transform") ?? "",
    );
    return {
      x: Number(m?.[1]),
      y: Number(m?.[2]),
      viewport:
        document
          .querySelector("#tree-container svg > g")
          ?.getAttribute("transform") ?? null,
      spouse: [
        ...document.querySelectorAll('#tree-container line[stroke="#d4a9c6"]'),
      ].map((l) => ({
        x1: Number(l.getAttribute("x1")),
        y1: Number(l.getAttribute("y1")),
        x2: Number(l.getAttribute("x2")),
        y2: Number(l.getAttribute("y2")),
      })),
    };
  });
}

function endpointNear(
  l: { x1: number; y1: number; x2: number; y2: number },
  x: number,
  y: number,
): boolean {
  return (
    Math.hypot(l.x1 - x, l.y1 - y) < 0.5 || Math.hypot(l.x2 - x, l.y2 - y) < 0.5
  );
}

/** Open the demo tree at Otto Weber (I33); Klara Schneider is his spouse, so
 *  the root card carries a spouse link that must follow a drag. */
async function openOttoTree(page: Page): Promise<void> {
  await waitUntilGeocoded(page);
  await page.locator("#person-search").fill("Otto Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Otto Weber" })
    .first()
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();
}

test("dragging a node moves it and its connected edge without panning", async ({
  page,
}) => {
  await openOttoTree(page);

  const rootLoc = page.locator('#tree-container g[role="button"][tabindex="0"]');
  await expect(rootLoc).toHaveCount(1);
  const box = await rootLoc.boundingBox();
  expect(box).not.toBeNull();

  const before = await readTree(page);
  // The demo tree opens at scale 1, so screen px and world units match.
  expect(before.viewport).toContain("scale(1)");
  // The two side midpoints where a spouse link can touch the card: the
  // node card is 200x76 world units, and at scale 1 those are screen px.
  const touchPoints = [
    { x: before.x, y: before.y + 38 },
    { x: before.x + 200, y: before.y + 38 },
  ];
  // Find the spouse link that touches the root and remember its far end.
  let farEnd: { x: number; y: number } | null = null;
  for (const l of before.spouse) {
    for (const t of touchPoints) {
      if (endpointNear(l, t.x, t.y)) {
        farEnd =
          Math.hypot(l.x1 - t.x, l.y1 - t.y) < 0.5
            ? { x: l.x2, y: l.y2 }
            : { x: l.x1, y: l.y1 };
      }
    }
  }
  expect(farEnd).not.toBeNull();
  const far = farEnd!;

  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  // While the drag is live the cursor shows grabbing.
  expect(
    await rootLoc.evaluate((g) => getComputedStyle(g).cursor),
  ).toBe("grabbing");
  await page.mouse.move(cx + 100, cy + 50, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100); // The redraw is throttled to one frame.

  const after = await readTree(page);
  // The card moved by exactly the screen delta.
  expect(after.x - before.x).toBeCloseTo(100, 0);
  expect(after.y - before.y).toBeCloseTo(50, 0);
  // Dragging a node must not pan the canvas: the viewport transform is
  // unchanged.
  expect(after.viewport).toBe(before.viewport);
  // The spouse link endpoint that touched the card followed it by the same
  // delta; the far end (Klara's side) stayed put.
  const followed = after.spouse.some((l) =>
    touchPoints.some(
      (t) =>
        endpointNear(l, t.x + 100, t.y + 50) && endpointNear(l, far.x, far.y),
    ),
  );
  expect(followed).toBe(true);
  // After the drag the cursor is back to grab, and the drag did not select
  // (the person panel still shows Otto Weber).
  expect(
    await rootLoc.evaluate((g) => getComputedStyle(g).cursor),
  ).toBe("grab");
  await expect(page.locator("#person-panel h2")).toHaveText("Otto Weber");
});

test("nodes show a grab cursor before any drag", async ({ page }) => {
  await openOttoTree(page);
  const cursor = await page.evaluate(
    () =>
      getComputedStyle(
        document.querySelector('#tree-container g[role="button"]')!,
      ).cursor,
  );
  expect(cursor).toBe("grab");
});