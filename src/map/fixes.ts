export interface CoordinateFix {
  lat: number;
  lon: number;
}

export const FIXES_KEY = "gtv-place-fixes";

// Minimal storage shape so tests can pass an in-memory object instead of localStorage.
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type CoordinateParseResult =
  | { ok: true; fix: CoordinateFix }
  | { ok: false; error: string };

export function parseCoordinateFix(
  latInput: string,
  lonInput: string,
): CoordinateParseResult {
  const latText = latInput.trim();
  const lonText = lonInput.trim();
  if (latText === "" || lonText === "") {
    return { ok: false, error: "Latitude and longitude are both required." };
  }
  const lat = Number(latText);
  const lon = Number(lonText);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { ok: false, error: "Enter numeric latitude and longitude." };
  }
  if (lat < -90 || lat > 90) {
    return { ok: false, error: "Latitude must be between -90 and 90." };
  }
  if (lon < -180 || lon > 180) {
    return { ok: false, error: "Longitude must be between -180 and 180." };
  }
  return { ok: true, fix: { lat, lon } };
}

export function loadPlaceFixes(
  storage: KeyValueStorage = localStorage,
): Record<string, CoordinateFix> {
  try {
    const raw = storage.getItem(FIXES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CoordinateFix>;
    const fixes: Record<string, CoordinateFix> = {};
    for (const [place, fix] of Object.entries(parsed)) {
      if (fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lon)) {
        fixes[place] = { lat: fix.lat, lon: fix.lon };
      }
    }
    return fixes;
  } catch {
    return {};
  }
}

export function savePlaceFix(
  place: string,
  fix: CoordinateFix,
  storage: KeyValueStorage = localStorage,
): void {
  const fixes = loadPlaceFixes(storage);
  fixes[place] = fix;
  storage.setItem(FIXES_KEY, JSON.stringify(fixes));
}