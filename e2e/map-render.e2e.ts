import { fileURLToPath } from "node:url";
import {
  expect,
  markerCount,
  test,
  uploadGedcom,
  waitUntilGeocoded,
} from "./support";

const FIXTURE = fileURLToPath(new URL("./fixtures/family.ged", import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("resolved places get markers and the side list shows statuses", async ({
  page,
}) => {
  await uploadGedcom(page, FIXTURE);
  await waitUntilGeocoded(page);

  // Berlin and Paris are the only known places in the fixture.
  await expect(markerCount(page)).toHaveCount(2);

  const list = page.locator("#places-list li");
  await expect(list).toHaveCount(3);
  await expect(list.filter({ hasText: "Berlin" })).toHaveAttribute(
    "data-status",
    "ok",
  );
  await expect(list.filter({ hasText: "Paris" })).toHaveAttribute(
    "data-status",
    "ok",
  );
  const unknown = list.filter({ hasText: "Xyzoth-9" });
  await expect(unknown).toHaveAttribute("data-status", "warn");
  await expect(unknown).toContainText("unresolved");
});