import { createHash } from "node:crypto";
import { db } from "../config/database.js";
import type { ProductHit } from "../whatsapp/replies.js";
import { subcategoryTitle, subcategoriesForCategory } from "../whatsapp/flowCatalog.js";
import { interpretQuery, type ParsedQuery, type SearchContext } from "./interpret.js";
import { rankProducts } from "./rank.js";
import { sqlNotEdibleCategory } from "../utils/edibleCategory.js";

const SESSION_MS = 6 * 60 * 60 * 1000;

type ProductRow = {
  id: number;
  name: string;
  description?: string | null;
  category?: string | null;
  subcategory?: string | null;
  brand?: string | null;
  specifications?: string | null;
  price: string | null;
  currency: string | null;
  quantity: string | null;
  thumbnail_url: string | null;
  score: string | null;
};

function hit(row: ProductRow): ProductHit {
  return {
    id: Number(row.id),
    name: row.name,
    price: row.price == null ? null : Number(row.price),
    currency: row.currency || "NGN",
    quantity: Number(row.quantity ?? 0),
    thumbnail_url: row.thumbnail_url,
    path: `/${row.id}`,
  };
}

async function loadSession(from: string): Promise<SearchContext | null> {
  const pool = await db();
  const { rows } = await pool.query<{ context: SearchContext }>(
    `SELECT context FROM whatsapp_search_sessions
     WHERE wa_from = $1 AND expires_at > NOW()`,
    [from],
  );
  return rows[0]?.context ?? null;
}

async function saveSession(from: string, context: SearchContext): Promise<void> {
  const pool = await db();
  await pool.query(
    `INSERT INTO whatsapp_search_sessions (wa_from, context, expires_at)
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (wa_from) DO UPDATE
     SET context = EXCLUDED.context, expires_at = EXCLUDED.expires_at`,
    [from, JSON.stringify(context), new Date(Date.now() + SESSION_MS).toISOString()],
  );
}

function searchableText(row: {
  name: string;
  description: string | null;
  category: string | null;
  subcategory: string | null;
  brand: string | null;
  specifications: unknown;
}): string {
  return [
    row.name,
    row.description,
    row.category,
    row.subcategory,
    row.brand,
    JSON.stringify(row.specifications ?? {}),
  ].filter(Boolean).join("\n");
}

export async function embedText(text: string, fetchImpl: typeof fetch = fetch): Promise<number[] | null> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key || !text.trim()) return null;
  const model = process.env.OPENAI_EMBEDDING_MODEL?.trim() || "text-embedding-3-small";
  const response = await fetchImpl("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, input: text.slice(0, 8000) }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`OpenAI embeddings failed (HTTP ${response.status}).`);
  const body = await response.json() as { data?: Array<{ embedding?: number[] }> };
  return body.data?.[0]?.embedding ?? null;
}

export async function indexProduct(productId: number): Promise<void> {
  if (!process.env.OPENAI_API_KEY?.trim()) return;
  const pool = await db();
  const { rows } = await pool.query<{
    name: string;
    description: string | null;
    category: string | null;
    subcategory: string | null;
    brand: string | null;
    specifications: unknown;
  }>(
    `SELECT name, description, category, subcategory, brand, specifications
     FROM products WHERE id = $1`,
    [productId],
  );
  const row = rows[0];
  if (!row) return;
  const content = searchableText(row);
  const hash = createHash("sha256").update(content).digest("hex");
  const existing = await pool.query(
    `SELECT 1 FROM product_embeddings WHERE product_id = $1 AND content_hash = $2`,
    [productId, hash],
  );
  if (existing.rowCount) return;
  const embedding = await embedText(content);
  if (!embedding) return;
  await pool.query(
    `INSERT INTO product_embeddings (product_id, content_hash, embedding, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (product_id) DO UPDATE
     SET content_hash = EXCLUDED.content_hash,
         embedding = EXCLUDED.embedding,
         updated_at = NOW()`,
    [productId, hash, embedding],
  );
}

export function queueProductIndex(productId: number | null | undefined): void {
  if (!productId) return;
  void indexProduct(productId).catch((error: unknown) => {
    console.error(JSON.stringify({
      event: "search.index_failed",
      productId,
      error: error instanceof Error ? error.message : "index failed",
    }));
  });
}

const CATALOG_TERMS: Record<string, string[]> = {
  footwear: ["footwear & accessories", "footwear", "shoes", "sneakers", "slides", "flats"],
  clothing: ["apparel & accessories", "apparel", "clothing", "gowns", "shirts"],
  "mobile accessories": ["gadgets & phone accessories", "phone accessories", "mobile devices", "smartphones"],
  bags: ["handbags", "tote bags", "bags"],
  kitchen: ["home decor", "kitchen"],
};

function expandedTerms(query: ParsedQuery, broad: boolean): string[] {
  const base = broad
    ? query.keywords
    : [query.category, query.subcategory, query.color, ...query.keywords];
  const catalog = query.category ? CATALOG_TERMS[query.category] ?? [] : [];
  return [...new Set([...base, ...catalog].filter((term): term is string => Boolean(term && term.trim())))];
}

async function keywordSearch(query: ParsedQuery, broad: boolean): Promise<ProductHit[]> {
  const pool = await db();
  const terms = expandedTerms(query, broad);
  if (terms.length === 0 && !query.brand) return [];
  const patterns = (terms.length ? terms : [query.brand ?? ""]).map((term) => `%${term.replace(/[%_]/g, "")}%`);
  const { rows } = await pool.query<ProductRow>(
    `SELECT p.id, p.name, p.thumbnail_url,
            MAX(p.description) AS description,
            MAX(p.category) AS category,
            MAX(p.subcategory) AS subcategory,
            MAX(p.brand) AS brand,
            MAX(p.specifications::text) AS specifications,
            MIN(i.price) AS price,
            COALESCE(MAX(i.currency), 'NGN') AS currency,
            COALESCE(SUM(i.quantity), 0) AS quantity,
            0 AS score
     FROM products p
     INNER JOIN shops s ON s.id = p.shop_id AND s.status IN ('active', 'pending_approval')
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE p.is_published = true
       AND p.status = 'active'
       AND ${sqlNotEdibleCategory("p.category")}
       AND (
         $1::text[] = '{}'::text[]
         OR p.name ILIKE ANY($1)
         OR COALESCE(p.category, '') ILIKE ANY($1)
         OR COALESCE(p.subcategory, '') ILIKE ANY($1)
         OR COALESCE(p.brand, '') ILIKE ANY($1)
         OR COALESCE(p.description, '') ILIKE ANY($1)
       )
       AND ($2::text IS NULL OR COALESCE(p.brand, '') ILIKE $2)
       AND ($3::text IS NULL OR p.name ILIKE $3 OR COALESCE(p.category, '') ILIKE $3 OR COALESCE(p.description, '') ILIKE $3)
       AND ($4::text IS NULL OR p.name ILIKE $4 OR COALESCE(p.specifications::text, '') ILIKE $4 OR COALESCE(p.description, '') ILIKE $4)
     GROUP BY p.id
     HAVING ($5::numeric IS NULL OR MIN(i.price) >= $5)
        AND ($6::numeric IS NULL OR MIN(i.price) <= $6)
        AND (COALESCE(SUM(i.quantity), 0) > 0 OR BOOL_OR(i.allow_backorder))
     ORDER BY p.is_featured DESC, p.published_at DESC NULLS LAST
     LIMIT $7`,
    [
      patterns,
      query.brand ? `%${query.brand}%` : null,
      query.gender ? `%${query.gender}%` : null,
      !broad && query.color ? `%${query.color}%` : null,
      query.priceMin,
      query.priceMax,
      Number(process.env.SEARCH_CANDIDATE_LIMIT ?? 40),
    ],
  );
  const minimum = Number(process.env.SEARCH_MIN_RELEVANCE ?? 0.15);
  const limit = Number(process.env.SEARCH_MAX_RESULTS ?? 10);
  return rankProducts(query, rows.map((row) => ({ ...row, ...hit(row) })), minimum, limit);
}

function cosine(left: number[], right: number[]): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (leftNorm === 0 || rightNorm === 0) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

async function vectorSearch(text: string): Promise<ProductHit[]> {
  if (!process.env.OPENAI_API_KEY?.trim()) return [];
  let vector: number[] | null = null;
  try {
    vector = await embedText(text);
  } catch (error) {
    console.error(JSON.stringify({
      event: "search.embed_failed",
      error: error instanceof Error ? error.message : "embed failed",
    }));
    return [];
  }
  if (!vector) return [];
  const pool = await db();
  const { rows } = await pool.query<{ product_id: number; embedding: number[] }>(
    `SELECT product_id, embedding FROM product_embeddings LIMIT 400`,
  );
  const ranked = rows
    .map((row) => ({ id: row.product_id, score: cosine(vector, row.embedding) }))
    .filter((row) => row.score >= 0.25)
    .sort((left, right) => right.score - left.score)
    .slice(0, 10);
  if (ranked.length === 0) return [];
  const { rows: products } = await pool.query<ProductRow>(
    `SELECT p.id, p.name, p.thumbnail_url,
            MIN(i.price) AS price,
            COALESCE(MAX(i.currency), 'NGN') AS currency,
            COALESCE(SUM(i.quantity), 0) AS quantity,
            0 AS score
     FROM products p
     INNER JOIN shops s ON s.id = p.shop_id AND s.status IN ('active', 'pending_approval')
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE p.id = ANY($1::int[])
       AND p.is_published = true
       AND p.status = 'active'
       AND ${sqlNotEdibleCategory("p.category")}
     GROUP BY p.id
     HAVING COALESCE(SUM(i.quantity), 0) > 0 OR BOOL_OR(i.allow_backorder)`,
    [ranked.map((row) => row.id)],
  );
  const order = new Map(ranked.map((row, index) => [row.id, index]));
  return products.map(hit).sort((left, right) => (order.get(left.id) ?? 99) - (order.get(right.id) ?? 99));
}

function mergeHits(groups: ProductHit[][]): ProductHit[] {
  const seen = new Set<number>();
  const merged: ProductHit[] = [];
  for (const group of groups) {
    for (const product of group) {
      if (seen.has(product.id)) continue;
      seen.add(product.id);
      merged.push(product);
      if (merged.length >= 10) return merged;
    }
  }
  return merged;
}

export async function discoverProducts(from: string, text: string): Promise<ProductHit[]> {
  let previous: SearchContext | null = null;
  try {
    previous = await loadSession(from);
  } catch (error) {
    console.error(JSON.stringify({
      event: "search.session_failed",
      error: error instanceof Error ? error.message : "session failed",
    }));
  }
  const parsed = await interpretQuery(text, previous);
  console.info(JSON.stringify({
    event: "search.interpreted",
    text,
    intent: parsed.intent,
    category: parsed.category,
    subcategory: parsed.subcategory,
    keywords: parsed.keywords,
    brand: parsed.brand,
    gender: parsed.gender,
    color: parsed.color,
    priceMin: parsed.priceMin,
    priceMax: parsed.priceMax,
  }));
  if (parsed.intent === "other" || (parsed.keywords.length === 0 && !parsed.category)) return [];
  let products = mergeHits([await keywordSearch(parsed, false), await vectorSearch([parsed.category, ...parsed.keywords].filter(Boolean).join(" "))]);
  if (products.length === 0) {
    products = await keywordSearch({ ...parsed, brand: null, color: null, gender: null, priceMin: null, priceMax: null }, true);
  }
  console.info(JSON.stringify({ event: "search.results", count: products.length, ids: products.map((product) => product.id) }));
  try {
    await saveSession(from, parsed);
  } catch (error) {
    console.error(JSON.stringify({
      event: "search.session_save_failed",
      error: error instanceof Error ? error.message : "session save failed",
    }));
  }
  return products;
}

export async function searchByCategorySelection(categoryId: string, subcategoryKey: string): Promise<ProductHit[]> {
  const category = await subcategoriesForCategory(categoryId);
  const title = category ? subcategoryTitle(category.subcategories, subcategoryKey) : null;
  if (!category || !title) return [];
  const pool = await db();
  const { rows } = await pool.query<ProductRow>(
    `SELECT p.id, p.name, p.thumbnail_url,
            MIN(i.price) AS price,
            COALESCE(MAX(i.currency), 'NGN') AS currency,
            COALESCE(SUM(i.quantity), 0) AS quantity,
            0 AS score
     FROM products p
     INNER JOIN shops s ON s.id = p.shop_id AND s.status IN ('active', 'pending_approval')
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE p.is_published = true
       AND p.status = 'active'
       AND ${sqlNotEdibleCategory("p.category")}
       AND LOWER(BTRIM(p.category)) = LOWER($1)
       AND (
         LOWER(BTRIM(p.subcategory)) = LOWER($2)
         OR LOWER(REGEXP_REPLACE(BTRIM(p.subcategory), '[^a-zA-Z0-9]+', '-', 'g')) = LOWER($3)
       )
     GROUP BY p.id
     HAVING COALESCE(SUM(i.quantity), 0) > 0 OR BOOL_OR(i.allow_backorder)
     ORDER BY p.is_featured DESC
     LIMIT 10`,
    [category.categoryName, title, subcategoryKey],
  );
  return rows.map(hit);
}

export async function backfillProductEmbeddings(limit = 200): Promise<number> {
  const pool = await db();
  const { rows } = await pool.query<{ id: number }>(
    `SELECT p.id
     FROM products p
     LEFT JOIN product_embeddings e ON e.product_id = p.id
     WHERE p.is_published = true AND p.status = 'active' AND e.product_id IS NULL
     ORDER BY p.id
     LIMIT $1`,
    [limit],
  );
  let indexed = 0;
  for (const row of rows) {
    try {
      await indexProduct(row.id);
      indexed += 1;
    } catch (error) {
      console.error(JSON.stringify({
        event: "search.backfill_failed",
        productId: row.id,
        error: error instanceof Error ? error.message : "backfill failed",
      }));
    }
  }
  return indexed;
}
