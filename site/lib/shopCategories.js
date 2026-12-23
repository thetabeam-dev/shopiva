/**
 * `shops.category` is a text array. Older rows and APIs may still send one string.
 * @param {unknown} raw
 * @returns {string[]}
 */
export function parseShopCategories(raw) {
  if (Array.isArray(raw)) {
    return uniqueCategories(raw);
  }
  if (raw == null) return [];
  const text = String(raw).trim();
  if (!text) return [];
  if (text.startsWith("[") && text.endsWith("]")) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return uniqueCategories(parsed);
    } catch {
      // Fall through to a single label.
    }
  }
  if (text.startsWith("{") && text.endsWith("}")) {
    return uniqueCategories(
      text
        .slice(1, -1)
        .split(",")
        .map((part) => part.trim().replace(/^"|"$/g, "")),
    );
  }
  if (text.includes(",")) {
    return uniqueCategories(text.split(","));
  }
  return uniqueCategories([text]);
}

/** Compare category keys even when one side uses underscores. */
export function shopCategoryMatchKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** @param {unknown[]} values */
function uniqueCategories(values) {
  const out = [];
  for (const value of values) {
    const key = String(value ?? "")
      .trim()
      .toLowerCase()
      .replace(/^"|"$/g, "");
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}
