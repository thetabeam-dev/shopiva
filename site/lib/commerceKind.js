/**
 * Customer marketplace mode: edibles vs non-edibles.
 *
 * Port of `deedyte/src/utils/commerceKind.js`. Edibles = Bakery & Confectionery
 * only. The site adds an "all" option (the app always has one of the two
 * selected) so the Explore page shows every shop until the visitor narrows it.
 *
 * @module lib/commerceKind
 */

export const COMMERCE_KIND_ALL = "all";
export const COMMERCE_KIND_EDIBLE = "edible";
export const COMMERCE_KIND_NON_EDIBLE = "non_edible";

/** Temporary: hide the edibles marketplace and the edible / non-edible choice. */
export const EDIBLES_SECTION_ENABLED = false;

/** @typedef {"all" | "edible" | "non_edible"} CommerceKind */

export const COMMERCE_KIND_OPTIONS = Object.freeze([
  { key: COMMERCE_KIND_ALL, label: "All shops", description: "Every shop on DeeDyte" },
  { key: COMMERCE_KIND_EDIBLE, label: "Edibles", description: "Bakery & Confectionary" },
  {
    key: COMMERCE_KIND_NON_EDIBLE,
    label: "Non-edibles",
    description: "Fashion, electronics, beauty, and more",
  },
]);

const EDIBLE_CATEGORY_KEYS = new Set([
  "bakery and confectionery",
  "bakery and confectionary",
  "bakery confectionery",
  "bakery confectionary",
  "bakery",
  "confectionery",
  "confectionary",
]);

/** @param {unknown} value */
export function categoryKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True for the Bakery & Confectionery parent category (or close spellings). */
export function isEdibleCategory(value) {
  const key = categoryKey(value);
  if (!key) return false;
  if (EDIBLE_CATEGORY_KEYS.has(key)) return true;
  return key.includes("bakery") && key.includes("confection");
}

/**
 * @param {unknown} category
 * @param {CommerceKind} kind
 */
export function matchesCommerceKind(category, kind) {
  const edible = isEdibleCategory(category);
  if (!EDIBLES_SECTION_ENABLED) return !edible;
  if (kind === COMMERCE_KIND_ALL) return true;
  return kind === COMMERCE_KIND_EDIBLE ? edible : !edible;
}

/**
 * Normalize shop category fields from discover / map / storefront payloads.
 * @param {Record<string, any> | null | undefined} shop
 * @returns {string[]}
 */
export function shopCategoryList(shop) {
  if (!shop || typeof shop !== "object") return [];
  const raw = shop.categories ?? shop.category;
  const list = Array.isArray(raw) ? raw : String(raw ?? "").replace(/[{}"]/g, "").split(",");
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const label = String(item ?? "").trim();
    const key = categoryKey(label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

/**
 * Strict shop filter for Explore / map / lists (same rule as the app):
 * shops with no categories are hidden and every category must match the kind.
 * @param {Record<string, any> | null | undefined} shop
 * @param {CommerceKind} kind
 */
export function shopMatchesCommerceKind(shop, kind) {
  const cats = shopCategoryList(shop);
  if (!cats.length) return false;
  if (!EDIBLES_SECTION_ENABLED) return cats.some((cat) => !isEdibleCategory(cat));
  if (kind === COMMERCE_KIND_ALL) return true;
  return cats.every((cat) => matchesCommerceKind(cat, kind));
}

/** SQL predicate that is true for non-edible category labels. */
export function sqlNotEdibleCategory(columnSql) {
  if (EDIBLES_SECTION_ENABLED) return "TRUE";
  const key = `TRIM(BOTH FROM regexp_replace(
    regexp_replace(
      regexp_replace(
        regexp_replace(LOWER(BTRIM(COALESCE(${columnSql}, ''))), '&', ' and ', 'g'),
        '[_-]+', ' ', 'g'
      ),
      '[^a-z0-9]+', ' ', 'g'
    ),
    '\\s+', ' ', 'g'
  ))`;
  return `(
    ${key} NOT IN (
      'bakery and confectionery',
      'bakery and confectionary',
      'bakery confectionery',
      'bakery confectionary',
      'bakery',
      'confectionery',
      'confectionary'
    )
    AND NOT (${key} LIKE '%bakery%' AND ${key} LIKE '%confection%')
  )`;
}

/** @param {CommerceKind} kind */
export function commerceKindOption(kind) {
  return COMMERCE_KIND_OPTIONS.find((row) => row.key === kind) ?? COMMERCE_KIND_OPTIONS[0];
}

/** @param {CommerceKind} kind */
export function commerceKindLabel(kind) {
  return commerceKindOption(kind).label;
}
