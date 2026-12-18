import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Request, Response } from "express";
import { db } from "../config/database.js";
import { discoverProducts, searchByCategorySelection } from "../search/discover.js";
import {
  listFlowCategories,
  subcategoriesForCategory,
  subcategoryTitle,
  type FlowOption,
} from "./flowCatalog.js";
import { decryptFlowRequest, encryptFlowResponse, type EncryptedFlowRequest } from "./flows.js";

const BLANK_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const FALLBACK_IMAGE = BLANK_PNG;
const MAX_IMAGE_BYTES = 300_000;
const IMAGE_TIMEOUT_MS = 8_000;

export type FlowExchangeBody = {
  action?: string;
  screen?: string;
  flow_token?: string;
  data?: Record<string, unknown>;
};

export type FlowProduct = { id: string; title: string; description: string };

export type FlowProductDetail = {
  product_id: string;
  product_name: string;
  product_price: string;
  product_description: string;
  vendor_name: string;
  vendor_location: string;
  product_image_base64: string;
};

type Catalog = {
  categories: () => Promise<FlowOption[]>;
  subcategories: typeof subcategoriesForCategory;
  search: (query: string, sessionKey: string) => Promise<FlowProduct[]>;
  categoryProducts: (categoryId: string, subcategoryId: string) => Promise<FlowProduct[]>;
  product: (productId: string) => Promise<FlowProductDetail | null>;
};

function money(currency: string | null, price: number | null): string {
  if (price == null || !Number.isFinite(price)) return "Price on request";
  const amount = price.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return `${currency || "NGN"} ${amount}`;
}

function clip(value: string, max: number): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function shopLocationLabel(location: unknown): string {
  let value = location;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "Location unavailable";
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      return trimmed;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Location unavailable";
  const row = value as Record<string, unknown>;
  const city = typeof row.city === "string" ? row.city.trim() : "";
  const state = typeof row.state === "string" ? row.state.trim() : "";
  const address = typeof row.address === "string" ? row.address.trim() : "";
  const place = [city, state].filter(Boolean).join(", ") || address;
  return place || "Location unavailable";
}

function listingDescription(summary: string, location: string): string {
  const detail = summary.trim() || "Product";
  return clip(`${detail} | Shop location: ${location || "Location unavailable"}`, 300);
}

async function shopListingFacts(productIds: number[]): Promise<Map<number, { description: string; location: string }>> {
  const facts = new Map<number, { description: string; location: string }>();
  if (productIds.length === 0) return facts;
  const pool = await db();
  const { rows } = await pool.query<{ id: number; description: string | null; location: unknown }>(
    `SELECT p.id, p.description, s.location
     FROM products p
     INNER JOIN shops s ON s.id = p.shop_id
     WHERE p.id = ANY($1::int[])`,
    [productIds],
  );
  for (const row of rows) {
    facts.set(Number(row.id), {
      description: row.description?.trim() || "",
      location: shopLocationLabel(row.location),
    });
  }
  return facts;
}

async function toFlowProducts(products: Array<{ id: number; name: string; price: number | null; currency: string }>): Promise<FlowProduct[]> {
  const facts = await shopListingFacts(products.map((product) => product.id));
  return products.slice(0, 10).map((product) => {
    const fact = facts.get(product.id);
    return {
      id: String(product.id),
      title: clip(product.price == null ? product.name : `${product.name} - ${money(product.currency, product.price)}`, 80),
      description: listingDescription(fact?.description || product.name, fact?.location || "Location unavailable"),
    };
  });
}

async function searchProductsForFlow(query: string, sessionKey: string): Promise<FlowProduct[]> {
  const products = await discoverProducts(sessionKey || "shop", query);
  return toFlowProducts(products);
}

async function categoryProductsForFlow(categoryId: string, subcategoryId: string): Promise<FlowProduct[]> {
  const products = await searchByCategorySelection(categoryId, subcategoryId);
  return toFlowProducts(products);
}

async function productDetailsForFlow(productId: string): Promise<FlowProductDetail | null> {
  const id = Number(productId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    name: string;
    description: string | null;
    thumbnail_url: string | null;
    vendor: string | null;
    location: unknown;
    price: string | null;
    currency: string | null;
    quantity: string | null;
  }>(
    `SELECT p.id, p.name, p.description, p.thumbnail_url, s.name AS vendor, s.location,
            MIN(i.price) AS price,
            COALESCE(MAX(i.currency), 'NGN') AS currency,
            COALESCE(SUM(i.quantity), 0) AS quantity
     FROM products p
     INNER JOIN shops s ON s.id = p.shop_id
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE p.id = $1 AND p.is_published = true AND p.status = 'active'
     GROUP BY p.id, s.name, s.location
     HAVING COALESCE(SUM(i.quantity), 0) > 0 OR BOOL_OR(i.allow_backorder)`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    product_id: String(row.id),
    product_name: row.name,
    product_price: money(row.currency, row.price == null ? null : Number(row.price)),
    product_description: clip(row.description || "No description yet.", 300),
    vendor_name: row.vendor?.trim() || "DeeDyte vendor",
    vendor_location: shopLocationLabel(row.location),
    product_image_base64: await flowProductImageBase64(row.thumbnail_url),
  };
}

export function imageMime(bytes: Buffer): "image/jpeg" | "image/png" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  return null;
}

function privateAddress(ip: string): boolean {
  const value = ip.toLowerCase();
  if (value === "::1" || value.startsWith("fe80:") || value.startsWith("fc") || value.startsWith("fd")) return true;
  if (!isIP(value) || value.includes(":")) return false;
  const [a = -1, b = -1] = value.split(".").map(Number);
  return a === 10 || a === 127 || a === 0
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127);
}

async function publicHttpsUrl(raw: string): Promise<URL | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return null;
  try {
    const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((row) => row.address);
    if (ips.length === 0 || ips.some(privateAddress)) return null;
  } catch {
    return null;
  }
  return url;
}

function imageHost(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

function logImage(details: Record<string, unknown>): void {
  console.info(JSON.stringify({ event: "whatsapp.flow_image", ...details }));
}

export async function flowProductImageBase64(url: string | null): Promise<string> {
  const source = url?.trim() ?? "";
  if (!source) {
    logImage({ available: false, converted: false, fallback: true, reason: "missing_url" });
    return FALLBACK_IMAGE;
  }
  let current = source;
  try {
    for (let hop = 0; hop < 3; hop += 1) {
      const target = await publicHttpsUrl(current);
      if (!target) {
        logImage({ available: true, host: imageHost(current), converted: false, fallback: true, reason: "blocked_url" });
        return FALLBACK_IMAGE;
      }
      const response = await fetch(target, {
        redirect: "manual",
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
      });
      const contentType = response.headers.get("content-type");
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get("location");
        logImage({
          available: true,
          host: target.host,
          status: response.status,
          contentType,
          converted: false,
          reason: "redirect",
        });
        if (!next) {
          logImage({ available: true, host: target.host, converted: false, fallback: true, reason: "redirect_missing" });
          return FALLBACK_IMAGE;
        }
        current = new URL(next, target).toString();
        continue;
      }
      if (!response.ok) {
        logImage({
          available: true,
          host: target.host,
          status: response.status,
          contentType,
          converted: false,
          fallback: true,
          reason: "download_failed",
        });
        return FALLBACK_IMAGE;
      }
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
        logImage({
          available: true,
          host: target.host,
          status: response.status,
          contentType,
          bytes: declared,
          converted: false,
          fallback: true,
          reason: "too_large",
        });
        return FALLBACK_IMAGE;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      const mime = imageMime(bytes);
      if (!mime || bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
        logImage({
          available: true,
          host: target.host,
          status: response.status,
          contentType,
          bytes: bytes.length,
          mime,
          converted: false,
          fallback: true,
          reason: !mime ? "unsupported_format" : "too_large",
        });
        return FALLBACK_IMAGE;
      }
      const encoded = bytes.toString("base64");
      logImage({
        available: true,
        host: target.host,
        status: response.status,
        contentType,
        bytes: bytes.length,
        mime,
        converted: true,
        fallback: false,
        chars: encoded.length,
      });
      return encoded;
    }
  } catch (error) {
    logImage({
      available: true,
      host: imageHost(current),
      converted: false,
      fallback: true,
      reason: error instanceof Error ? error.message : "download_failed",
    });
    return FALLBACK_IMAGE;
  }
  logImage({ available: true, host: imageHost(current), converted: false, fallback: true, reason: "too_many_redirects" });
  return FALLBACK_IMAGE;
}

const databaseCatalog: Catalog = {
  categories: listFlowCategories,
  subcategories: subcategoriesForCategory,
  search: searchProductsForFlow,
  categoryProducts: categoryProductsForFlow,
  product: productDetailsForFlow,
};

function productResults(message: string, products: FlowProduct[]): Record<string, unknown> {
  const rows = products.length > 0
    ? products
    : [{ id: "0", title: "No matching products", description: "Try another search or category." }];
  return { screen: "PRODUCT_RESULTS", data: { results_message: message, products: rows } };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function errorScreen(screen: string, message: string): Record<string, unknown> {
  return { screen, data: { error_message: message } };
}

export async function handleFlowDataExchange(
  body: FlowExchangeBody,
  catalog: Catalog = databaseCatalog,
): Promise<Record<string, unknown>> {
  if (body.action === "ping") return { data: { status: "active" } };

  const token = text(body.flow_token);
  const secret = process.env.WHATSAPP_FLOW_TOKEN_SECRET?.trim();
  const tokenOk = Boolean(token) && (!secret || token === secret || token.startsWith("shop-"));
  if (!tokenOk) {
    return errorScreen(body.screen || "CATEGORY_SELECTION", "This shopping session is not valid.");
  }

  const data = body.data ?? {};
  const requested = flowAction(body);

  if (body.action === "BACK" || body.action === "INIT") {
    try {
      const categories = await catalog.categories();
      return { screen: "CATEGORY_SELECTION", data: { categories } };
    } catch (error) {
      console.error(JSON.stringify({
        event: "whatsapp.flow_categories_failed",
        error: error instanceof Error ? error.message : "category lookup failed",
      }));
      return productResults("Categories are unavailable right now. Try again.", []);
    }
  }

  switch (requested) {
    case "AI_PRODUCT_SEARCH":
      return searchProducts(data, catalog, token);
    case "GET_SUBCATEGORIES":
      return getSubcategories(text(data.category_id), catalog);
    case "CATEGORY_PRODUCT_SEARCH":
      return searchByCategory(text(data.category_id), text(data.subcategory_id), catalog);
    case "GET_PRODUCT_DETAILS":
      return getProductDetails(text(data.product_id), catalog);
    default:
      console.error(JSON.stringify({
        event: "whatsapp.flow_unsupported_action",
        action: requested || null,
        screen: body.screen ?? null,
      }));
      return productResults("That step could not be completed. Try again.", []);
  }
}

function flowAction(body: FlowExchangeBody): string {
  const data = body.data ?? {};
  const named = text(data.action);
  if (named && named !== "data_exchange") return named;
  const screen = text(body.screen);
  if (screen === "SEARCH_PRODUCTS" || text(data.search_query)) return "AI_PRODUCT_SEARCH";
  if (screen === "PRODUCT_RESULTS" || text(data.product_id)) return "GET_PRODUCT_DETAILS";
  if (screen === "SUBCATEGORY_SELECTION" || (text(data.category_id) && text(data.subcategory_id))) {
    return "CATEGORY_PRODUCT_SEARCH";
  }
  if (screen === "CATEGORY_SELECTION" || text(data.category_id)) return "GET_SUBCATEGORIES";
  return "";
}

async function searchProducts(
  data: Record<string, unknown>,
  catalog: Catalog,
  token: string,
): Promise<Record<string, unknown>> {
  const query = text(data.search_query);
  if (!query || query.length > Number(process.env.SEARCH_QUERY_MAX_LENGTH ?? 500)) {
    return productResults("Enter a short description of the product you want.", []);
  }
  try {
    const products = await catalog.search(query, token);
    return productResults(
      products.length ? "We found these products for you." : "No products matched that search. Try another description.",
      products,
    );
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_search_failed",
      error: error instanceof Error ? error.message : "search failed",
    }));
    return productResults("Search is unavailable right now. Try again in a moment.", []);
  }
}

async function getSubcategories(categoryId: string, catalog: Catalog): Promise<Record<string, unknown>> {
  if (!categoryId) return productResults("Choose a category.", []);
  const category = await catalog.subcategories(categoryId);
  if (!category) return productResults("That category is not available.", []);
  if (category.subcategories.length === 0) return productResults("This category has no product types yet.", []);
  return {
    screen: "SUBCATEGORY_SELECTION",
    data: {
      category_id: category.categoryId,
      category_name: category.categoryName,
      subcategories: category.subcategories,
    },
  };
}

async function searchByCategory(
  categoryId: string,
  subcategoryId: string,
  catalog: Catalog,
): Promise<Record<string, unknown>> {
  if (!categoryId || !subcategoryId) {
    return productResults("Choose a category and a product type.", []);
  }
  const category = await catalog.subcategories(categoryId);
  const title = category ? subcategoryTitle(category.subcategories, subcategoryId) : null;
  if (!category || !title) {
    return productResults("That product type is not available.", []);
  }
  try {
    const products = await catalog.categoryProducts(categoryId, subcategoryId);
    return productResults(
      products.length ? `${title} in ${category.categoryName}` : `No ${title} products are available yet.`,
      products,
    );
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_category_products_failed",
      error: error instanceof Error ? error.message : "category search failed",
    }));
    return productResults("Those products could not be loaded. Try again.", []);
  }
}

async function getProductDetails(productId: string, catalog: Catalog): Promise<Record<string, unknown>> {
  if (!productId || productId === "0") {
    return productResults("Select a product from the list.", []);
  }
  try {
    const product = await catalog.product(productId);
    if (!product) return productResults("That product is no longer available.", []);
    const image = product.product_image_base64;
    console.info(JSON.stringify({
      event: "whatsapp.flow_product_image",
      productId,
      included: typeof image === "string" && image.length > 0,
      chars: typeof image === "string" ? image.length : 0,
      rawBase64: typeof image === "string" && !image.startsWith("data:") && !image.startsWith("http"),
    }));
    return { screen: "PRODUCT_DETAILS", data: product };
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_product_failed",
      error: error instanceof Error ? error.message : "product lookup failed",
    }));
    return productResults("That product could not be opened. Try another one.", []);
  }
}

export async function WhatsAppFlowDataController(request: Request, response: Response): Promise<void> {
  try {
    const decrypted = decryptFlowRequest(request.body as EncryptedFlowRequest);
    const body = (decrypted.decryptedBody ?? {}) as FlowExchangeBody;
    const data = body.data ?? {};
    console.info(JSON.stringify({
      event: "whatsapp.flow_request",
      action: body.action ?? null,
      payloadAction: typeof data.action === "string" ? data.action : null,
      screen: body.screen ?? null,
    }));
    const flowResponse = await handleFlowDataExchange(body);
    console.info(JSON.stringify({
      event: "whatsapp.flow_response",
      screen: flowResponse.screen ?? null,
      dataKeys: flowResponse.data && typeof flowResponse.data === "object"
        ? Object.keys(flowResponse.data as Record<string, unknown>)
        : [],
    }));
    const encrypted = encryptFlowResponse(
      flowResponse,
      decrypted.aesKey,
      decrypted.initialVector,
    );
    response.status(200).type("text/plain").send(encrypted);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_exchange_failed",
      error: error instanceof Error ? error.message : "decrypt failed",
    }));
    response.sendStatus(421);
  }
}
