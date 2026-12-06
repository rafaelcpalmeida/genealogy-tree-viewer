import { describe, expect, it } from "vitest";
import {
  FIXES_KEY,
  loadPlaceFixes,
  parseCoordinateFix,
  savePlaceFix,
  type KeyValueStorage,
} from "./fixes";

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe("parseCoordinateFix", () => {
  it("accepts values within bounds, including the edges", () => {
    expect(parseCoordinateFix("51.5", "-0.1")).toEqual({
      ok: true,
      fix: { lat: 51.5, lon: -0.1 },
    });
    expect(parseCoordinateFix("90", "180")).toEqual({
      ok: true,
      fix: { lat: 90, lon: 180 },
    });
    expect(parseCoordinateFix("-90", "-180")).toEqual({
      ok: true,
      fix: { lat: -90, lon: -180 },
    });
  });

  it("rejects out-of-range values", () => {
    expect(parseCoordinateFix("90.1", "0").ok).toBe(false);
    expect(parseCoordinateFix("-91", "0").ok).toBe(false);
    expect(parseCoordinateFix("0", "180.1").ok).toBe(false);
    expect(parseCoordinateFix("0", "-181").ok).toBe(false);
  });

  it("rejects empty inputs", () => {
    expect(parseCoordinateFix("", "10").ok).toBe(false);
    expect(parseCoordinateFix("10", "").ok).toBe(false);
    expect(parseCoordinateFix("", "").ok).toBe(false);
  });

  it("rejects non-numeric inputs", () => {
    expect(parseCoordinateFix("abc", "10").ok).toBe(false);
    expect(parseCoordinateFix("10", "nonsense").ok).toBe(false);
  });
});

describe("place fix storage", () => {
  it("round-trips fixes through storage", () => {
    const storage = memoryStorage();
    savePlaceFix("Unknownham, Shire", { lat: 12.5, lon: -3.25 }, storage);
    expect(loadPlaceFixes(storage)).toEqual({
      "Unknownham, Shire": { lat: 12.5, lon: -3.25 },
    });
  });

  it("keeps existing fixes when adding a new one", () => {
    const storage = memoryStorage();
    savePlaceFix("A", { lat: 1, lon: 2 }, storage);
    savePlaceFix("B", { lat: 3, lon: 4 }, storage);
    expect(loadPlaceFixes(storage)).toEqual({
      A: { lat: 1, lon: 2 },
      B: { lat: 3, lon: 4 },
    });
  });

  it("returns an empty map when nothing is stored", () => {
    expect(loadPlaceFixes(memoryStorage())).toEqual({});
  });

  it("ignores corrupted stored data", () => {
    const storage = memoryStorage();
    storage.setItem(FIXES_KEY, "{not json");
    expect(loadPlaceFixes(storage)).toEqual({});
  });
});