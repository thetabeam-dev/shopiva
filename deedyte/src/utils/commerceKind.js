/**
 * Customer marketplace mode: edibles vs non-edibles.
 * Edibles = Bakery & Confectionery only (and that category's sub-types).
 */

export const COMMERCE_KIND_EDIBLE = 'edible';
export const COMMERCE_KIND_NON_EDIBLE = 'non_edible';

/** Temporary: hide the edibles marketplace and the edible / non-edible choice. */
export const EDIBLES_SECTION_ENABLED = false;

/** @typedef {'edible' | 'non_edible'} CommerceKind */

export const COMMERCE_KIND_OPTIONS = Object.freeze([
  {
    key: COMMERCE_KIND_EDIBLE,
    label: 'Edibles',
    description: 'Bakery & Confectionary',
    icon: 'restaurant-outline',
  },
  {
    key: COMMERCE_KIND_NON_EDIBLE,
    label: 'Non-edibles',
    description: 'Fashion, electronics, beauty, and more',
    icon: 'shirt-outline',
  },
]);

/** Canonical edible parent category keys after {@link categoryKey}. */
const EDIBLE_CATEGORY_KEYS = new Set([
  'bakery and confectionery',
  'bakery and confectionary',
  'bakery confectionery',
  'bakery confectionary',
  'bakery',
  'confectionery',
  'confectionary',
]);

export function categoryKey(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * True when the label is the Bakery & Confectionery parent category
 * (or a close spelling variant). Subcategory labels alone are not edible parents.
 * @param {unknown} value
 */
export function isEdibleCategory(value) {
  const key = categoryKey(value);
  if (!key) return false;
  if (EDIBLE_CATEGORY_KEYS.has(key)) return true;
  const hasBakery = key.includes('bakery');
  const hasConfection = key.includes('confection');
  return hasBakery && hasConfection;
}

/**
 * @param {unknown} category
 * @param {CommerceKind} kind
 */
export function matchesCommerceKind(category, kind) {
  const edible = isEdibleCategory(category);
  if (!EDIBLES_SECTION_ENABLED) return !edible;
  return kind === COMMERCE_KIND_EDIBLE ? edible : !edible;
}

/**
 * Catalog row for the edible parent category, if present.
 * @param {Array<Record<string, unknown>> | null | undefined} categoryRows
 * @returns {Record<string, unknown> | null}
 */
export function findEdibleCategoryRow(categoryRows) {
  const rows = Array.isArray(categoryRows) ? categoryRows : [];
  return rows.find((entry) => isEdibleCategory(entry?.category)) ?? null;
}

/**
 * Normalized category query value for edible product fetches.
 * @param {Array<Record<string, unknown>> | null | undefined} categoryRows
 */
export function edibleCategoryFilterKey(categoryRows) {
  const row = findEdibleCategoryRow(categoryRows);
  const fromRow = categoryKey(row?.category);
  return fromRow || 'bakery and confectionery';
}

/**
 * Subcategory chip labels for the edible Home categories section.
 * @param {Array<Record<string, unknown>> | null | undefined} categoryRows
 * @returns {string[]}
 */
export function edibleSubcategoryLabels(categoryRows) {
  const row = findEdibleCategoryRow(categoryRows);
  const fromApi = Array.isArray(row?.subcategories) ? row.subcategories : [];
  const names = [];
  const seen = new Set();
  for (const entry of fromApi) {
    if ((entry?.existingProductCount ?? entry?.existing_product_count ?? 0) <= 0) continue;
    const label = String(entry?.subcategory ?? '').trim().toLowerCase();
    const key = categoryKey(label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(label);
  }
  return names;
}

/**
 * Normalize shop category fields from discover / map / storefront payloads.
 * @param {Record<string, unknown> | null | undefined} shop
 * @returns {string[]}
 */
export function shopCategoryList(shop) {
  if (!shop || typeof shop !== 'object') return [];
  const raw = shop.categories ?? shop.category;
  const list = Array.isArray(raw)
    ? raw
    : String(raw ?? '')
        .replace(/[{}"]/g, '')
        .split(',');
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const label = String(item ?? '').trim();
    const key = categoryKey(label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

/**
 * Strict shop filter for Explore / map / lists.
 * - Shops with no categories are hidden (unknown ≠ related).
 * - Every shop category must match the selected commerce kind (no mixed shops).
 * @param {Record<string, unknown> | null | undefined} shop
 * @param {CommerceKind} kind
 */
export function shopMatchesCommerceKind(shop, kind) {
  const cats = shopCategoryList(shop);
  if (!cats.length) return false;
  if (!EDIBLES_SECTION_ENABLED) {
    return cats.some((cat) => !isEdibleCategory(cat));
  }
  return cats.every((cat) => matchesCommerceKind(cat, kind));
}

/**
 * @param {CommerceKind} kind
 */
export function commerceKindOption(kind) {
  return (
    COMMERCE_KIND_OPTIONS.find((row) => row.key === kind) ?? COMMERCE_KIND_OPTIONS[0]
  );
}

/**
 * @param {CommerceKind} kind
 */
export function commerceKindLabel(kind) {
  return commerceKindOption(kind)?.label ?? 'Bakery & Confectionary';
}

/**
 * @param {CommerceKind} kind
 */
export function commerceKindIcon(kind) {
  const hit = COMMERCE_KIND_OPTIONS.find((row) => row.key === kind);
  return hit?.icon ?? 'restaurant-outline';
}
