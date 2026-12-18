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
  shopping_option?: string;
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

  const action = body.action ?? "";
  const data = body.data ?? {};
  const payloadAction = text(data.action) || action;
  const categoryId = text(data.category_id);
  const selectedSubcategory = text(data.subcategory_id);

  if (payloadAction === "AI_PRODUCT_SEARCH") {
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

  if (payloadAction === "CATEGORY_PRODUCT_SEARCH") {
    if (!categoryId || !selectedSubcategory) {
      return productResults("Choose a category and a product type.", []);
    }
    const category = await catalog.subcategories(categoryId);
    const title = category ? subcategoryTitle(category.subcategories, selectedSubcategory) : null;
    if (!category || !title) {
      return productResults("That product type is not available.", []);
    }
    try {
      const products = await catalog.categoryProducts(categoryId, selectedSubcategory);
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

  if (payloadAction === "GET_PRODUCT_DETAILS") {
    const productId = text(data.product_id);
    if (!productId || productId === "0") {
      return productResults("Select a product from the list.", []);
    }
    try {
      const product = await catalog.product(productId);
      if (!product) {
        return productResults("That product is no longer available.", []);
      }
      return { screen: "PRODUCT_DETAILS", data: product };
    } catch (error) {
      console.error(JSON.stringify({
        event: "whatsapp.flow_product_failed",
        error: error instanceof Error ? error.message : "product lookup failed",
      }));
      return productResults("That product could not be opened. Try another one.", []);
    }
  }

  if (action === "BACK" || action === "INIT") {
    try {
      const categories = await catalog.categories();
      return { screen: "CATEGORY_SELECTION", data: { categories } };
    } catch (error) {
      console.error(JSON.stringify({
        event: "whatsapp.flow_categories_failed",
        error: error instanceof Error ? error.message : "category lookup failed",
      }));
      return errorScreen("WELCOME", "Categories are unavailable right now.");
    }
  }

  if (!categoryId) {
    return errorScreen("WELCOME", "Choose Search for products or Shop by category.");
  }

  const category = await catalog.subcategories(categoryId);
  if (!category) {
    return errorScreen("CATEGORY_SELECTION", "That category is not available.");
  }
  if (category.subcategories.length === 0) {
    return errorScreen("CATEGORY_SELECTION", "This category has no product types yet.");
  }

  if (selectedSubcategory) {
    const title = subcategoryTitle(category.subcategories, selectedSubcategory);
    if (!title) {
      return {
        screen: "SUBCATEGORY_SELECTION",
        data: {
          category_id: category.categoryId,
          category_name: category.categoryName,
          subcategories: category.subcategories,
          error_message: "Choose a product type from the list.",
        },
      };
    }
  }

  return {
    screen: "SUBCATEGORY_SELECTION",
    data: {
      category_id: category.categoryId,
      category_name: category.categoryName,
      subcategories: category.subcategories,
    },
  };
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
      shoppingOption: typeof data.shopping_option === "string" ? data.shopping_option : body.shopping_option ?? null,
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
