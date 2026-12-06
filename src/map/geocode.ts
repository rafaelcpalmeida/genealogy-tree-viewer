const MIN_INTERVAL_MS = 1000;

const cache = new Map<string, { lat: number; lon: number } | null>();

let queue: Promise<void> = Promise.resolve();
let lastRequestAt = 0;

// Requests identify the app by the browser Referer; Nominatim requires a valid identifier, this is it.
function request(
  place: string,
  fetchFn: typeof fetch,
): Promise<{ lat: number; lon: number } | null> {
  return new Promise((resolve) => {
    queue = queue.then(async () => {
      const wait = Math.max(0, lastRequestAt + MIN_INTERVAL_MS - Date.now());
      if (wait > 0) {
        await new Promise((r) => setTimeout(r, wait));
      }
      lastRequestAt = Date.now();
      try {
        const response = await fetchFn(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(place)}`,
        );
        if (!response.ok) {
          resolve(null);
          return;
        }
        const results = (await response.json()) as { lat?: string; lon?: string }[];
        if (!Array.isArray(results) || results.length === 0) {
          resolve(null);
          return;
        }
        resolve({ lat: Number(results[0].lat), lon: Number(results[0].lon) });
      } catch {
        resolve(null);
      }
    });
  });
}

export function geocodePlace(
  place: string,
  fetchFn: typeof fetch,
): Promise<{ lat: number; lon: number } | null> {
  if (cache.has(place)) {
    return Promise.resolve(cache.get(place) ?? null);
  }
  return request(place, fetchFn).then((result) => {
    cache.set(place, result);
    return result;
  });
}