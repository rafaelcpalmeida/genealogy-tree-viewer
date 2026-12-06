import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, uploadGedcom } from "./support";

const COUNT = 1500;

/**
 * Pure GEDCOM generator: one lineage chain of `count` individuals, each
 * person the child of the next (I0's parent is I1, and so on). No places,
 * so uploading triggers no geocoding.
 */
export function chainGedcom(count: number): string {
  const lines = ["0 HEAD", "1 SOUR scale-test"];
  for (let i = 0; i < count; i++) {
    lines.push(`0 @I${i}@ INDI`, `1 NAME Person ${i}`);
  }
  for (let i = 0; i < count - 1; i++) {
    lines.push(`0 @F${i}@ FAM`, `1 HUSB @I${i + 1}@`, `1 CHID @I${i}@`);
  }
  lines.push("0 TRLR");
  return lines.join("\n");
}

test("a 1500-person chain renders and interacts within 15 seconds", async ({
  page,
}) => {
  await page.goto("/");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gtv-scale-"));
  const file = path.join(dir, "chain.ged");
  fs.writeFileSync(file, chainGedcom(COUNT), "utf8");

  const start = Date.now();
  await uploadGedcom(page, file);
  // The Tree tab unlocks once a person is picked from the search.
  await page.locator("#person-search").fill("Person 0");
  await page
    .locator("#search-results button")
    .filter({ hasText: "Person 0" })
    .click();

  // Opening Person 0 pulls in the whole 1500-person chain as ancestors.
  const nodes = page.locator('#tree-container g[role="button"]');
  await expect(nodes).toHaveCount(COUNT, { timeout: 15_000 });

  // Interaction: selecting the person focuses the root node; Enter selects.
  const focused = page.evaluate(
    () => document.activeElement?.getAttribute("aria-label"),
  );
  await expect(focused).resolves.toContain("Person 0");
  await page.keyboard.press("Enter");
  await expect(
    page.locator('#tree-container g[role="button"][aria-pressed="true"]'),
  ).toHaveCount(1);
  await expect(page.locator("#person-panel h2")).toHaveText("Person 0");

  expect(Date.now() - start).toBeLessThan(15_000);
  fs.rmSync(dir, { recursive: true, force: true });
});