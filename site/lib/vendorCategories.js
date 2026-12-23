/**
 * Normalize GET /categories rows the same way the mobile app does,
 * then build an mvp_category-compatible tree for create-product filters.
 */

function parseStringArray(raw) {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v ?? "").trim().toLowerCase()).filter(Boolean);
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parseStringArray(parsed);
    } catch {
      return [];
    }
  }
  return [];
}

function parseObject(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * @param {unknown} rows
 * @returns {{ id: number | null; category: string; variants: unknown; productType: Record<string, string[]> }[]}
 */
export function normalizeCategoryRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const normalized = [];

  for (const row of list) {
    const category = String(row?.category ?? "").trim().toLowerCase();
    if (!category) continue;

    const rawProductType = parseObject(row?.["product-type"] ?? row?.product_type ?? row?.productType);
    /** @type {Record<string, string[]>} */
    const productType = {};
    for (const [subKey, subValues] of Object.entries(rawProductType)) {
      const key = String(subKey ?? "").trim().toLowerCase();
      if (!key) continue;
      productType[key] = parseStringArray(subValues);
    }

    normalized.push({
      id: Number.isFinite(Number(row?.id)) ? Number(row.id) : null,
      category,
      variants: row?.variants,
      productType,
    });
  }

  normalized.sort((a, b) => a.category.localeCompare(b.category));
  return normalized;
}

/**
 * @param {{ category: string; variants: unknown; productType: Record<string, string[]> }[]} rows
 */
export function toMvpCompatibleTree(rows) {
  /** @type {Record<string, Array<Record<string, Record<string, Record<string, never>>>>>} */
  const tree = {};

  for (const row of Array.isArray(rows) ? rows : []) {
    /** @type {Record<string, Record<string, Record<string, never>>>} */
    const block = {};
    const subEntries = Object.entries(row.productType || {});

    if (subEntries.length > 0) {
      for (const [subCategory, typeList] of subEntries) {
        block[subCategory] = {};
        for (const type of typeList) {
          block[subCategory][type] = {};
        }
      }
    } else {
      const variants = parseStringArray(row.variants);
      if (variants.length > 0) {
        block.general = {};
        for (const variant of variants) {
          block.general[variant] = {};
        }
      }
    }

    tree[row.category] = [block];
  }

  return tree;
}

/**
 * Parse category.variants JSON into { field: options[] }.
 * @param {unknown} raw
 * @returns {Record<string, string[]>}
 */
export function parseCategoryVariantFields(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  /** @type {Record<string, string[]>} */
  const out = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!Array.isArray(value)) continue;
    out[key] = value
      .map((item) => {
        if (item && typeof item === "object") {
          return String(item.label ?? item.value ?? item.name ?? "").trim();
        }
        return String(item ?? "").trim();
      })
      .filter(Boolean);
  }
  return out;
}

function toCategoryLabel(raw) {
  return String(raw ?? "")
    .trim()
    .split(/[\s_]+/)
    .map((word) => (word ? `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}` : word))
    .join(" ");
}

/**
 * Flatten category product-type JSON into the same comma-separated labels the app uses.
 * @param {unknown} productType
 * @returns {string}
 */
export function productTypeLabels(productType) {
  const names = [];
  const seen = new Set();
  const push = (value) => {
    const text = String(value ?? "").trim();
    const key = text.toLowerCase();
    if (!text || seen.has(key)) return;
    seen.add(key);
    names.push(toCategoryLabel(text));
  };
  const walk = (node) => {
    if (Array.isArray(node)) {
      node.forEach(push);
      return;
    }
    if (node && typeof node === "object") {
      Object.values(node).forEach(walk);
    }
  };
  walk(productType);
  return names.join(", ");
}

/**
 * Shop category picker options from GET /categories rows.
 * @param {unknown} rows
 * @returns {{ value: string; label: string; productTypes: string }[]}
 */
export function toShopCategoryOptions(rows) {
  return normalizeCategoryRows(rows).map((row) => ({
    value: row.category,
    label: toCategoryLabel(row.category),
    productTypes: productTypeLabels(row.productType),
  }));
}

export async function fetchVendorCategories() {
  const res = await fetch("/api/backend/categories?includeEdibles=1", {
    credentials: "include",
  });
  const data = await res.json().catch(() => []);
  if (!res.ok) {
    throw new Error(
      data?.error || data?.message || `Could not load categories (HTTP ${res.status}).`,
    );
  }
  const rows = normalizeCategoryRows(Array.isArray(data) ? data : []);
  return {
    rows,
    categoryTree: toMvpCompatibleTree(rows),
    options: toShopCategoryOptions(Array.isArray(data) ? data : []),
  };
}
