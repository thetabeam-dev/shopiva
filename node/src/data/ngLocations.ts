import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

type NigeriaZone = {
  name: string;
  cities: string[];
};

export type LocationOption = {
  id: string;
  title: string;
};

const CITY_PLACEHOLDER: LocationOption = { id: "0", title: "Select a state first" };

function loadZones(): NigeriaZone[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "ng-locations.json"),
    path.resolve(here, "../../src/data/ng-locations.json"),
  ];
  for (const file of candidates) {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
      if (Array.isArray(parsed)) return parsed as NigeriaZone[];
    } catch {
      // Try the next compiled or source location.
    }
  }
  throw new Error("Nigeria location file is missing.");
}

const zones = loadZones();

function sameName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

export function nigeriaStateOptions(): LocationOption[] {
  return zones.map((zone) => ({ id: zone.name, title: zone.name }));
}

export function nigeriaCityOptions(state: string): LocationOption[] {
  const zone = zones.find((item) => sameName(item.name, state));
  if (!zone?.cities.length) return [CITY_PLACEHOLDER];
  return zone.cities.map((city) => ({ id: city, title: city }));
}

export function matchNigeriaState(state: string): string {
  return zones.find((zone) => sameName(zone.name, state))?.name ?? "";
}

export function cityBelongsToState(state: string, city: string): boolean {
  const zone = zones.find((item) => sameName(item.name, state));
  if (!zone || !city.trim() || city.trim() === "0") return false;
  return zone.cities.some((item) => sameName(item, city));
}
