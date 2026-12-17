import zones from "./zones.json";

export function matchNgState(raw) {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+state$/, "")
    .replace(/\s+/g, " ");
  if (!value) return "";
  if (value === "fct" || value === "abuja" || value === "federal capital territory") {
    return zones.find((zone) => zone.name === "FCT")?.name ?? "";
  }
  return zones.find((zone) => zone.name.toLowerCase() === value)?.name ?? "";
}

export function citiesForState(stateName) {
  return zones.find((zone) => zone.name === stateName)?.cities ?? [];
}

export function matchCity(stateName, raw) {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!value) return "";
  return citiesForState(stateName).find((city) => city.toLowerCase() === value) ?? "";
}

export const ngStates = zones.map((zone) => zone.name);
