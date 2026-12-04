/**
 * Customer marketplace mode: edibles vs non-edibles.
 * Shared helpers so Home, Explore, search, etc. stay in sync.
 */

export const COMMERCE_KIND_EDIBLE = 'edible';
export const COMMERCE_KIND_NON_EDIBLE = 'non_edible';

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

const EDIBLE_CATEGORY_KEYS = new Set([
  'fast food',
  'food',
  'foods',
  'groceries',
  'grocery',
  'beverages',
  'beverage',
  'drinks',
  'drink',
  'snacks',
  'snack',
  'bakery',
  'restaurant',
  'restaurants',
  'meat',
  'fruits',
  'fruit',
  'vegetables',
  'vegetable',
  'produce',
  'dairy',
  'confectionery',
  'meals',
  'meal',
  'catering',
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

export function isEdibleCategory(value) {
  const key = categoryKey(value);
  if (!key) return false;
  if (EDIBLE_CATEGORY_KEYS.has(key)) return true;
  return (
    key.includes('food') ||
    key.includes('grocery') ||
    key.includes('beverage') ||
    key.includes('drink') ||
    key.includes('snack') ||
    key.includes('meal')
  );
}

/**
 * @param {unknown} category
 * @param {CommerceKind} kind
 */
export function matchesCommerceKind(category, kind) {
  const edible = isEdibleCategory(category);
  return kind === COMMERCE_KIND_EDIBLE ? edible : !edible;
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
