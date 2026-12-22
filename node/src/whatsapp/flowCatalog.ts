import { db } from "../config/database.js";
import { isEdibleCategory } from "../utils/edibleCategory.js";

export type FlowOption = { id: string; title: string };

const GROUP_KEYS = new Set(["male", "female", "unisex"]);

export function titleCase(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .map((word) => (word === "&" ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

export function subcategoryId(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function collectProductTypes(value: unknown, into = new Map<string, string>()): Map<string, string> {
  if (typeof value === "string") {
    const raw = value.trim();
    if (!raw) return into;
    const id = subcategoryId(raw);
    if (id && !into.has(id)) into.set(id, titleCase(raw));
    return into;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectProductTypes(item, into);
    return into;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (!GROUP_KEYS.has(key.trim().toLowerCase())) collectProductTypes(key, into);
      collectProductTypes(child, into);
    }
  }
  return into;
}

export function parseProductTypes(productType: unknown): FlowOption[] {
  let value = productType;
  if (typeof productType === "string") {
    const trimmed = productType.trim();
    if (!trimmed) return [];
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      value = trimmed;
    }
  }
  return [...collectProductTypes(value).entries()].map(([id, title]) => ({ id, title }));
}

export async function listFlowCategories(): Promise<FlowOption[]> {
  const pool = await db();
  const { rows } = await pool.query<{ id: number; category: string }>(
    `SELECT id, category
     FROM categories
     WHERE category IS NOT NULL AND BTRIM(category) <> ''
     ORDER BY category ASC`,
  );
  return rows
    .filter((row) => !isEdibleCategory(row.category))
    .map((row) => ({ id: String(row.id), title: titleCase(row.category) }));
}

export async function subcategoriesForCategory(categoryId: string): Promise<{
  categoryId: string;
  categoryName: string;
  subcategories: FlowOption[];
} | null> {
  if (!/^\d+$/.test(categoryId)) return null;
  const pool = await db();
  const { rows } = await pool.query<{ id: number; category: string; productType: string | null }>(
    `SELECT id, category, "product-type" AS "productType"
     FROM categories
     WHERE id = $1`,
    [Number(categoryId)],
  );
  const row = rows[0];
  if (!row || isEdibleCategory(row.category)) return null;
  return {
    categoryId: String(row.id),
    categoryName: titleCase(row.category),
    subcategories: parseProductTypes(row.productType),
  };
}

export function subcategoryTitle(options: FlowOption[], id: string): string | null {
  return options.find((option) => option.id === id)?.title ?? null;
}
