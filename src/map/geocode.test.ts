import { afterEach, describe, expect, it, vi } from "vitest";
import { geocodePlace } from "./geocode";

afterEach(() => {
  vi.useRealTimers();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("geocodePlace", () => {
  it("returns lat/lon from the first result", async () => {
    const fetchFn = vi.fn(
      async (..._args: Parameters<typeof fetch>) =>
        jsonResponse([{ lat: "51.5074", lon: "-0.1278" }, { lat: "1", lon: "2" }]),
    );
    const result = await geocodePlace("Unique Place Success 1", fetchFn);
    expect(result).toEqual({ lat: 51.5074, lon: -0.1278 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][0]).toContain(
      "q=Unique%20Place%20Success%201",
    );
  });

  it("returns null for an empty result array", async () => {
    const fetchFn = vi.fn(async () => jsonResponse([]));
    expect(await geocodePlace("Unique Place Empty 2", fetchFn)).toBeNull();
  });

  it("returns null for a non-OK response", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ error: "boom" }, 500));
    expect(await geocodePlace("Unique Place 500 3", fetchFn)).toBeNull();
  });

  it("never throws on network errors", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("network down");
    });
    expect(await geocodePlace("Unique Place Network 4", fetchFn)).toBeNull();
  });

  it("caches results per place string", async () => {
    const fetchFn = vi.fn(async () => jsonResponse([{ lat: "10", lon: "20" }]));
    const first = await geocodePlace("Unique Place Cache 5", fetchFn);
    const second = await geocodePlace("Unique Place Cache 5", fetchFn);
    expect(first).toEqual({ lat: 10, lon: 20 });
    expect(second).toEqual(first);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("spaces requests by at least one second", async () => {
    vi.useFakeTimers();
    const callTimes: number[] = [];
    const fetchFn = vi.fn(async () => {
      callTimes.push(Date.now());
      return jsonResponse([{ lat: "1", lon: "2" }]);
    });
    const first = geocodePlace("Unique Place Queue A 6", fetchFn);
    const second = geocodePlace("Unique Place Queue B 6", fetchFn);
    await vi.advanceTimersByTimeAsync(2000);
    await Promise.all([first, second]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(callTimes[1] - callTimes[0]).toBeGreaterThanOrEqual(1000);
  });
});