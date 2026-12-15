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
  // The desktop cold open fits the whole tree; read the scale so world
  // deltas can be checked against the screen deltas the drag produced.
  const scale = Number(
    /scale\(([\d.]+)\)/.exec(before.viewport ?? "")?.[1] ?? "1",
  );
  expect(scale).toBeGreaterThan(0);
  // The two side midpoints where a spouse link can touch the card: the
  // node card is 200x76 world units, and the spouse line endpoints are
  // world coordinates too, so the comparison is scale-free.
  const touchPoints = [
    { x: before.x, y: before.y + 38 },
    { x: before.x + 200, y: before.y + 38 },
  ];
  // The root must carry a spouse link before the drag.
  expect(
    before.spouse.some((l) =>
      touchPoints.some((t) => endpointNear(l, t.x, t.y)),
    ),
  ).toBe(true);

  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  // While the drag is live the cursor shows grabbing.
  expect(
    await rootLoc.evaluate((g) => getComputedStyle(g).cursor),
  ).toBe("grabbing");
  // Drag 100px left and 50px down: the rows no longer match, so the link
  // must reroute as an elbow below the lower box — never a diagonal. The
  // drag stays clear of Klara's box, so the link keeps drawing.
  await page.mouse.move(cx - 100, cy + 50, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100); // The redraw is throttled to one frame.

  const after = await readTree(page);
  // The card moved by exactly the screen delta: node drags convert screen
  // px to world units through the viewport scale.
  expect(after.x - before.x).toBeCloseTo(-100 / scale, 0);
  expect(after.y - before.y).toBeCloseTo(50 / scale, 0);
  // Dragging a node must not pan the canvas: the viewport transform is
  // unchanged.
  expect(after.viewport).toBe(before.viewport);
  // No drawn spouse line is diagonal (same-row couples only), and the
  // dragged couple's link became one elbow that intersects no third card.
  expect(
    after.spouse.filter((l) => Math.abs(l.y1 - l.y2) > 0.01),
  ).toEqual([]);
  const elbows = page.locator(
    '#tree-container path[data-spouse-elbow="true"]',
  );
  await expect(elbows).toHaveCount(1);
  const geometry = await page.evaluate(() => {
    const rects = [
      ...document.querySelectorAll('#tree-container g[role="button"]'),
    ].map((g) => {
      const m = /translate\((-?[\d.]+) (-?[\d.]+)\)/.exec(
        g.getAttribute("transform") ?? "",
      );
      return { x: Number(m?.[1]), y: Number(m?.[2]) };
    });
    const elbow = document.querySelector(
      '#tree-container path[data-spouse-elbow="true"]',
    )! as SVGPathElement;
    const len = elbow.getTotalLength();
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= 80; i++) {
      const p = elbow.getPointAtLength((len * i) / 80);
      pts.push({ x: p.x, y: p.y });
    }
    return { rects, pts };
  });
  // The elbow runs from one box's inner bottom corner to the other's; no
  // sampled point is strictly inside any card (the endpoint boxes are
  // touched only at their edge corners, which the strict bounds exclude).
  const atEdgeCorner = (
    p: { x: number; y: number },
    r: { x: number; y: number },
  ) =>
    (Math.abs(p.y - (r.y + 76)) < 1 || Math.abs(p.y - r.y) < 1) &&
    (Math.abs(p.x - r.x) < 1 || Math.abs(p.x - (r.x + 200)) < 1);
  const start = geometry.pts[0];
  const end = geometry.pts[geometry.pts.length - 1];
  expect(
    geometry.rects.some((r) => atEdgeCorner(start, r)) &&
      geometry.rects.some((r) => atEdgeCorner(end, r)),
  ).toBe(true);
  for (const r of geometry.rects) {
    for (const p of geometry.pts) {
      const inside =
        p.x > r.x && p.x < r.x + 200 && p.y > r.y && p.y < r.y + 76;
      expect(inside, `elbow crosses card at ${r.x},${r.y}`).toBe(false);
    }
  }
  // After the drag the cursor is back to grab, and the drag did not select
  // (the person panel still shows Otto Weber).
  expect(
    await rootLoc.evaluate((g) => getComputedStyle(g).cursor),
  ).toBe("grab");
  await expect(page.locator("#person-panel h2")).toHaveText("Otto Weber");
});

test("spouse link elbows around a third node's box after a drag", async ({
  page,
}) => {
  await waitUntilGeocoded(page);

  // Open the demo tree at Thomas Weber (I36): Otto Weber and Klara
  // Schneider sit one row above him, Thomas directly below Klara's side of
  // the couple — the layout from the user's bug report.
  await page.locator("#person-search").fill("Thomas Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Thomas Weber" })
    .nth(1)
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();

  const ottoLoc = page
    .locator('#tree-container g[role="button"]')
    .filter({ hasText: "Otto Weber" });
  await expect(ottoLoc).toHaveCount(1);
  const box = await ottoLoc.boundingBox();
  expect(box).not.toBeNull();

  // Drag Otto down-left so the straight spouse line to Klara Schneider
  // would cut through Thomas Weber's card.
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 300, cy + 200, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(100); // The redraw is throttled to one frame.

  const result = await page.evaluate(() => {
    // Thomas Weber's card rect (the root), from the DOM.
    const root = document.querySelector(
      '#tree-container g[role="button"][tabindex="0"]',
    )!;
    const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
      root.getAttribute("transform") ?? "",
    );
    const rect = { x: Number(m?.[1]), y: Number(m?.[2]) };
    const inRect = (x: number, y: number) =>
      x > rect.x && x < rect.x + 200 && y > rect.y && y < rect.y + 76;
    // The spouse link: sample the rendered elbow path densely.
    const elbows = [
      ...document.querySelectorAll(
        '#tree-container path[data-spouse-elbow="true"]',
      ),
    ];
    const straights = [
      ...document.querySelectorAll('#tree-container line[stroke="#d4a9c6"]'),
    ];
    let elbowHits = false;
    for (const p of elbows) {
      const path = p as SVGPathElement;
      const len = path.getTotalLength();
      for (let i = 0; i <= 60; i++) {
        const pt = path.getPointAtLength((len * i) / 60);
        if (inRect(pt.x, pt.y)) elbowHits = true;
      }
    }
    // Bus bounds: each bus group tags its stub bottom and min child top;
    // the bus horizontal must sit strictly between them.
    const buses = [
      ...document.querySelectorAll("#tree-container g[data-bus-stub-y]"),
    ].map((g) => {
      const stubY = Number(g.getAttribute("data-bus-stub-y"));
      const childTop = Number(g.getAttribute("data-bus-child-top"));
      const ys = [
        ...g.querySelectorAll("line"),
      ]
        .filter((l) => l.getAttribute("y1") === l.getAttribute("y2"))
        .map((l) => Number(l.getAttribute("y1")));
      return { stubY, childTop, ys };
    });
    return {
      elbows: elbows.length,
      straights: straights.length,
      elbowHits,
      buses,
    };
  });

  // The blocked straight link became one elbow; the tree's other spouse
  // couples (I9–I5, I1–I2) keep their straight lines. The elbow never
  // enters Thomas's card.
  expect(result.elbows).toBe(1);
  expect(result.straights).toBe(2);
  expect(result.elbowHits).toBe(false);
  // Every bus stays strictly between its stub row and the children row.
  expect(result.buses.length).toBeGreaterThan(0);
  for (const bus of result.buses) {
    expect(bus.ys).toHaveLength(1);
    const lo = Math.min(bus.stubY, bus.childTop);
    const hi = Math.max(bus.stubY, bus.childTop);
    for (const y of bus.ys) {
      expect(y).toBeGreaterThan(lo);
      expect(y).toBeLessThan(hi);
    }
  }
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

test("dragging a node does not select shell text", async ({ page }) => {
  await openOttoTree(page);
  const rootLoc = page.locator(
    '#tree-container g[role="button"][tabindex="0"]',
  );
  const box = await rootLoc.boundingBox();
  expect(box).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  // While the drag is live the body carries the no-selection class.
  expect(
    await page.evaluate(
      () => document.body.classList.contains("tree-node-drag"),
    ),
  ).toBe(true);
  await page.mouse.move(cx + 100, cy + 50, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  expect(
    await page.evaluate(
      () => document.body.classList.contains("tree-node-drag"),
    ),
  ).toBe(false);
  // No text selection escaped to the shell during the drag.
  const selection = await page.evaluate(
    () => window.getSelection()?.toString() ?? "",
  );
  expect(selection).toBe("");
});

test("an inverted drag keeps buses in the gap and every vertical attached", async ({
  page,
}) => {
  await waitUntilGeocoded(page);

  // Open the demo tree at the second Thomas Weber (I36): Otto Weber and
  // Klara Schneider sit one row above him. Dragging Otto well below the
  // children's row inverts the bus gap.
  await page.locator("#person-search").fill("Thomas Weber");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Thomas Weber" })
    .nth(1)
    .click();
  await expect(page.locator("#tree-panel")).toBeVisible();

  const ottoLoc = page
    .locator('#tree-container g[role="button"]')
    .filter({ hasText: "Otto Weber" });
  const box = await ottoLoc.boundingBox();
  expect(box).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 300, cy + 300, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(100); // The redraw is throttled to one frame.

  const result = await page.evaluate(() => {
    const nodes = [
      ...document.querySelectorAll('#tree-container g[role="button"]'),
    ].map((g) => {
      const m = /translate\((-?[\d.]+) (-?[\d.]+)\)/.exec(
        g.getAttribute("transform") ?? "",
      );
      return { x: Number(m?.[1]), y: Number(m?.[2]) };
    });
    const buses = [
      ...document.querySelectorAll("#tree-container g[data-bus-stub-y]"),
    ].map((g) => {
      const stubY = Number(g.getAttribute("data-bus-stub-y"));
      const childTop = Number(g.getAttribute("data-bus-child-top"));
      const busY = Number(g.getAttribute("data-bus-y"));
      const inverted = g.getAttribute("data-bus-inverted") === "true";
      // True horizontals/verticals only: a degenerate bus (one child
      // aligned with the stub) draws a zero-length horizontal point.
      const horizontals = [
        ...g.querySelectorAll("line"),
      ]
        .filter(
          (l) =>
            l.getAttribute("y1") === l.getAttribute("y2") &&
            l.getAttribute("x1") !== l.getAttribute("x2"),
        )
        .map((l) => Number(l.getAttribute("y1")));
      const verticals = [
        ...g.querySelectorAll("line"),
      ]
        .filter(
          (l) =>
            l.getAttribute("x1") === l.getAttribute("x2") &&
            l.getAttribute("y1") !== l.getAttribute("y2"),
        )
        .map((l) => ({
          y1: Number(l.getAttribute("y1")),
          y2: Number(l.getAttribute("y2")),
        }));
      return { stubY, childTop, busY, inverted, horizontals, verticals };
    });
    return { nodes, buses };
  });

  // The drag inverted at least one family's row gap.
  expect(result.buses.some((b) => b.inverted)).toBe(true);
  for (const bus of result.buses) {
    // At most one horizontal: the bus line (none when the bus degenerates
    // to a point at the stub).
    expect(bus.horizontals.length).toBeLessThanOrEqual(1);
    // The bus stays strictly between its stub row and the children row.
    const lo = Math.min(bus.stubY, bus.childTop);
    const hi = Math.max(bus.stubY, bus.childTop);
    expect(bus.busY).toBeGreaterThan(lo);
    expect(bus.busY).toBeLessThan(hi);
    // No dangling stub: every drawn vertical stays at the bus on one end
    // (within the 8px corner radius) and ends at a box edge or the 8px cap
    // on the other.
    for (const v of bus.verticals) {
      const vlo = Math.min(v.y1, v.y2);
      const vhi = Math.max(v.y1, v.y2);
      const nearBus = (y: number) => Math.abs(y - bus.busY) <= 8.5;
      expect(nearBus(vlo) || nearBus(vhi)).toBe(true);
      const far = nearBus(vlo) ? vhi : vlo;
      const isCap = Math.abs(far - (bus.busY + 8)) < 0.5;
      const isEdge = result.nodes.some(
        (n) =>
          Math.abs(far - n.y) < 0.5 || Math.abs(far - (n.y + 76)) < 0.5,
      );
      expect(isCap || isEdge).toBe(true);
    }
  }
});