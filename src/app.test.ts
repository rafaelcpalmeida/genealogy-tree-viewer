import { describe, expect, it } from "vitest";
import { APP_TITLE } from "./app";

describe("placeholder page", () => {
  it("exports the app title", () => {
    expect(APP_TITLE).toBe("Genealogy Tree Viewer");
  });
});
