import { createHash, randomBytes } from "node:crypto";
import { db } from "../config/database.js";
import { product as productModel } from "../models/business/product.js";
import { shop as shopModel } from "../models/business/shop.js";
import { isEdibleCategory, shopVisibleToCustomers } from "../utils/edibleCategory.js";

const TOKEN_PREFIX = "DEEDYTE_LINK:";
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export type DeferredDestination =
  | { type: "PRODUCT_DETAILS"; productId: string }
  | { type: "SHOP_DETAILS"; shopId: string; slug: string }
  | { type: "ORDER_DETAILS"; orderId: string }
  | { type: "REFERRAL"; referralCode: string };

export type ParsedDestinationPath =
  | { kind: "product"; productId: string; path: string }
  | { kind: "shop"; shopKey: string; path: string }
  | { kind: "order"; orderId: string; path: string }
  | { kind: "referral"; referralCode: string; path: string };

function ttlMs(): number {
  const raw = Number(process.env.DEFERRED_LINK_TTL_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TTL_MS;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function clipboardToken(token: string): string {
  return `${TOKEN_PREFIX}${token}`;
}

export function isDeferredToken(value: unknown): boolean {
  const token = clean(value).replace(/^DEEDYTE_LINK:/, "");
  return /^[A-Za-z0-9_-]{20,80}$/.test(token);
}

export function parseDestinationPath(raw: unknown): ParsedDestinationPath | null {
  const path = clean(raw).split("?")[0] || "";
  const product = path.match(/^\/(?:product\/)?(\d+)$/);
  if (product) return { kind: "product", productId: product[1]!, path: `/product/${product[1]}` };

  const shopMatch = path.match(/^\/(?:shop|store)\/([^/]+)$/);
  if (shopMatch) {
    const shopKey = decodeURIComponent(shopMatch[1] || "").trim();
    if (!shopKey) return null;
    return { kind: "shop", shopKey, path: `/shop/${shopKey}` };
  }

  const order = path.match(/^\/order\/(\d+)$/);
  if (order) return { kind: "order", orderId: order[1]!, path: `/order/${order[1]}` };

  const referral = path.match(/^\/referral\/([A-Za-z0-9_-]{2,64})$/);
  if (referral) return { kind: "referral", referralCode: referral[1]!, path: `/referral/${referral[1]}` };

  return null;
}

export async function parseDestination(raw: unknown): Promise<{ path: string; destination: DeferredDestination } | null> {
  const parsed = parseDestinationPath(raw);
  if (!parsed) return null;

  if (parsed.kind === "product") {
    const row = await productModel.getById(Number(parsed.productId));
    if (!row || row.is_published === false || isEdibleCategory(row.category)) return null;
    return { path: parsed.path, destination: { type: "PRODUCT_DETAILS", productId: parsed.productId } };
  }

  if (parsed.kind === "shop") {
    const shop = /^\d+$/.test(parsed.shopKey)
      ? (await shopModel.getShopById(Number(parsed.shopKey)))?.[0]
      : await shopModel.getStorefrontBySlug(parsed.shopKey);
    const id = Number((shop as { id?: unknown } | undefined)?.id);
    const slug = String((shop as { slug?: unknown } | undefined)?.slug ?? "").trim();
    const active = (shop as { isactive?: unknown } | undefined)?.isactive;
    const category = (shop as { category?: unknown } | undefined)?.category;
    if (!Number.isFinite(id) || id <= 0 || !slug || active === false || !shopVisibleToCustomers(category)) return null;
    return { path: `/shop/${id}`, destination: { type: "SHOP_DETAILS", shopId: String(id), slug } };
  }

  if (parsed.kind === "order") {
    const pool = await db();
    const { rows } = await pool.query<{ id: number }>(`SELECT id FROM orders WHERE id = $1 LIMIT 1`, [Number(parsed.orderId)]);
    if (!rows[0]) return null;
    return { path: parsed.path, destination: { type: "ORDER_DETAILS", orderId: parsed.orderId } };
  }

  return { path: parsed.path, destination: { type: "REFERRAL", referralCode: parsed.referralCode } };
}

export async function createDeferredLink(input: {
  destination: unknown;
  source?: unknown;
  platform?: unknown;
}): Promise<{ success: true; token: string; expiresAt: string } | { success: false; status: number; error: string }> {
  const parsed = await parseDestination(input.destination);
  if (!parsed) return { success: false, status: 400, error: "That destination cannot be opened." };

  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + ttlMs());
  const pool = await db();
  await pool.query(
    `INSERT INTO deferred_links (token_hash, destination, destination_type, source, platform, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      hashToken(token),
      parsed.path,
      parsed.destination.type,
      clean(input.source).slice(0, 40) || null,
      clean(input.platform).slice(0, 20) || null,
      expiresAt.toISOString(),
    ],
  );
  return { success: true, token, expiresAt: expiresAt.toISOString() };
}

export async function resolveDeferredLink(
  rawToken: unknown,
): Promise<{ success: true; destination: DeferredDestination } | { success: false; status: number; error: string }> {
  const token = clean(rawToken).replace(/^DEEDYTE_LINK:/, "");
  if (!isDeferredToken(token)) {
    return { success: false, status: 400, error: "This install link is invalid." };
  }

  const pool = await db();
  const { rows } = await pool.query<{ destination: string }>(
    `UPDATE deferred_links
        SET resolved_at = NOW()
      WHERE token_hash = $1
        AND resolved_at IS NULL
        AND expires_at > NOW()
      RETURNING destination`,
    [hashToken(token)],
  );
  const path = rows[0]?.destination;
  if (!path) return { success: false, status: 404, error: "This install link is invalid, expired, or already used." };

  const parsed = await parseDestination(path);
  if (!parsed) return { success: false, status: 404, error: "This install link is invalid, expired, or already used." };
  return { success: true, destination: parsed.destination };
}
