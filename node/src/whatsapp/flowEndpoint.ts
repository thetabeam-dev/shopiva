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

const BLANK_IMAGE = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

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
  product_image: string;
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

async function searchProductsForFlow(query: string, sessionKey: string): Promise<FlowProduct[]> {
  const products = await discoverProducts(sessionKey || "shop", query);
  return products.slice(0, 10).map((product) => ({
    id: String(product.id),
    title: clip(product.price == null ? product.name : `${product.name} - ${money(product.currency, product.price)}`, 80),
    description: clip(product.name, 80),
  }));
}

async function categoryProductsForFlow(categoryId: string, subcategoryId: string): Promise<FlowProduct[]> {
  const products = await searchByCategorySelection(categoryId, subcategoryId);
  return products.slice(0, 10).map((product) => ({
    id: String(product.id),
    title: clip(product.price == null ? product.name : `${product.name} - ${money(product.currency, product.price)}`, 80),
    description: clip(`${product.name}`, 80),
  }));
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
    price: string | null;
    currency: string | null;
    quantity: string | null;
  }>(
    `SELECT p.id, p.name, p.description, p.thumbnail_url, s.name AS vendor,
            MIN(i.price) AS price,
            COALESCE(MAX(i.currency), 'NGN') AS currency,
            COALESCE(SUM(i.quantity), 0) AS quantity
     FROM products p
     INNER JOIN shops s ON s.id = p.shop_id
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE p.id = $1 AND p.is_published = true AND p.status = 'active'
     GROUP BY p.id, s.name
     HAVING COALESCE(SUM(i.quantity), 0) > 0 OR BOOL_OR(i.allow_backorder)`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  const image = row.thumbnail_url?.startsWith("https://") ? row.thumbnail_url : BLANK_IMAGE;
  return {
    product_id: String(row.id),
    product_name: row.name,
    product_price: money(row.currency, row.price == null ? null : Number(row.price)),
    product_description: clip(row.description || "No description yet.", 300),
    vendor_name: row.vendor?.trim() || "DeeDyte vendor",
    product_image: image,
  };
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
