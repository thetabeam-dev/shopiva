/**
 * Temporary customer-catalog hide for Bakery & Confectionery.
 * Vendor management endpoints keep the full catalog.
 */

import { normalizeCategoryKey, sqlNormalizeCategoryKey } from "./categoryKey.js";

/** Flip to true to restore edible products, categories, and shops on customer APIs. */
export const EDIBLES_SECTION_ENABLED = false;

const EDIBLE_CATEGORY_KEYS = new Set([
  "bakery and confectionery",
  "bakery and confectionary",
  "bakery confectionery",
  "bakery confectionary",
  "bakery",
  "confectionery",
  "confectionary",
]);

export function isEdibleCategory(value: unknown): boolean {
  const key = normalizeCategoryKey(value);
  if (!key) return false;
  if (EDIBLE_CATEGORY_KEYS.has(key)) return true;
  return key.includes("bakery") && key.includes("confection");
}

/** SQL predicate that is true for non-edible category labels. */
export function sqlNotEdibleCategory(columnSql: string): string {
  if (EDIBLES_SECTION_ENABLED) return "TRUE";
  const key = sqlNormalizeCategoryKey(columnSql);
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

export function shopCategoryLabels(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }
  return String(value ?? "")
    .replace(/[{}"]/g, "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Customer discovery: keep a shop when any category is non-edible. */
export function shopVisibleToCustomers(categories: unknown): boolean {
  if (EDIBLES_SECTION_ENABLED) return true;
  const labels = shopCategoryLabels(categories);
  if (!labels.length) return false;
  return labels.some((label) => !isEdibleCategory(label));
}
