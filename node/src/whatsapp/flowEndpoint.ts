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
import { databaseCustomers, type CustomerFlowStore } from "./flowCustomer.js";
import { resolveFlowSession } from "./flowSession.js";
import { registerWhatsAppCustomer } from "./registerCustomer.js";
import { decryptFlowRequest, encryptFlowResponse, type EncryptedFlowRequest } from "./flows.js";
import { matchNigeriaState, nigeriaCityOptions, nigeriaStateOptions } from "../data/ngLocations.js";
import {
  flowProductConfigurationScreen,
  flowProductQuantityScreen,
  checkoutSelectionQuery,
  validateFlowProductConfiguration,
} from "./flowProductOptions.js";
import { buyerFromWhatsApp, checkoutUrlWithBuyer } from "./checkoutPrefill.js";
import { issueCheckoutLink } from "./checkoutLink.js";
import { authenticatedWhatsAppUrl } from "../services/whatsappMagicLink.js";
import { siteOrigin } from "./orderLink.js";
import { loadProductShop } from "./shipping.js";
const BLANK_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const FALLBACK_IMAGE = BLANK_PNG;
const MAX_IMAGE_BYTES = 300_000;
const IMAGE_TIMEOUT_MS = 8_000;

export type FlowExchangeBody = {
  version?: string;
  action?: string;
  screen?: string;
  flow_token?: string;
  data?: Record<string, unknown>;
};

export type FlowProduct = {
  id: string;
  title: string;
  description: string;
  image: string;
  "alt-text": string;
};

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
  productOptions?: (productId: string, product: FlowProductDetail) => Promise<Record<string, unknown> | null>;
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

export function listingLocation(location: string): string {
  const place = location.trim();
  if (!place || place === "Location unavailable") return "Shop location unavailable";
  return clip(`Shop location: ${place}`, 300);
}

async function shopListingFacts(productIds: number[]): Promise<Map<number, string>> {
  const facts = new Map<number, string>();
  if (productIds.length === 0) return facts;
  const pool = await db();
  const { rows } = await pool.query<{ id: number; location: unknown }>(
    `SELECT p.id, s.location
     FROM products p
     INNER JOIN shops s ON s.id = p.shop_id
     WHERE p.id = ANY($1::int[])`,
    [productIds],
  );
  for (const row of rows) {
    facts.set(Number(row.id), listingLocation(shopLocationLabel(row.location)));
  }
  return facts;
}

async function toFlowProducts(products: Array<{ id: number; name: string; price: number | null; currency: string; thumbnail_url?: string | null }>): Promise<FlowProduct[]> {
  const facts = await shopListingFacts(products.map((product) => product.id));
  return Promise.all(products.slice(0, 10).map(async (product) => {
    const fact = facts.get(product.id) || "Shop location unavailable";
    const price = product.price == null ? "" : money(product.currency, product.price);
    const name = product.name.trim() || "Product";
    return {
      id: String(product.id),
      title: clip(name, 30),
      description: clip([price, fact].filter(Boolean).join(" · "), 300),
      image: await flowProductImageBase64(product.thumbnail_url ?? null, 100_000),
      "alt-text": clip(name, 100),
    };
  }));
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

export async function flowProductImageBase64(url: string | null, maxBytes = MAX_IMAGE_BYTES): Promise<string> {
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
      if (Number.isFinite(declared) && declared > maxBytes) {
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
      if (!mime || bytes.length === 0 || bytes.length > maxBytes) {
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
    : [{
      id: "0",
      title: "No matching products",
      description: "Try another search or category.",
      image: FALLBACK_IMAGE,
      "alt-text": "No matching products",
    }];
  return { screen: "PRODUCT_RESULTS", data: { results_message: message, products: rows } };
}

function itemSummary(
  items: Array<{ id: string; title: string; description: string }>,
  empty: string,
): string {
  if (items.length === 0) return empty;
  if (items.length === 1 && items[0]?.id === "0") {
    return [items[0].title, items[0].description].filter(Boolean).join("\n") || empty;
  }
  return items.map((item) => `${item.title} | ${item.description}`).join("\n");
}

function listRows(
  items: Array<{ id: string; title: string; description: string }>,
  emptyTitle: string,
  emptyDescription: string,
): Array<{ id: string; title: string; description: string }> {
  if (items.length === 0) return [{ id: "0", title: emptyTitle, description: emptyDescription }];
  return items.map((item) => ({
    id: String(item.id),
    title: item.title,
    description: item.description,
  }));
}

function ordersScreen(
  message: string,
  orders: Array<{ id: string; title: string; description: string }> = [],
): Record<string, unknown> {
  return {
    screen: "ORDERS",
    data: {
      results_message: message,
      orders: listRows(orders, "No orders yet", "You haven't placed any orders yet."),
    },
  };
}

function returnsScreen(
  message: string,
  returns: Array<{ id: string; title: string; description: string }> = [],
): Record<string, unknown> {
  return {
    screen: "RETURNS",
    data: {
      results_message: message,
      returns: listRows(returns, "No returns yet", "You don't have any return requests."),
    },
  };
}

function disputesScreen(
  message: string,
  disputes: Array<{ id: string; title: string; description: string }> = [],
): Record<string, unknown> {
  return {
    screen: "DISPUTES",
    data: {
      results_message: message,
      disputes: listRows(disputes, "No disputes yet", "You don't have any disputes."),
    },
  };
}

function walletScreen(
  balance: string,
  transactions: Array<{ id: string; title: string; description: string }> = [],
): Record<string, unknown> {
  const recent = listRows(transactions, "No transactions yet", "No wallet transactions yet.");
  const empty = recent.length === 1 && recent[0]?.id === "0";
  return {
    screen: "WALLET",
    data: {
      balance,
      results_message: empty ? "No wallet transactions yet." : "Recent wallet transactions.",
      recent_transactions: recent,
    },
  };
}

function walletCreditScreen(
  bank: string,
  accountName: string,
  accountNumber: string,
): Record<string, unknown> {
  return {
    screen: "WALLET_CREDIT",
    data: {
      funding_message: "Transfer any amount here. It lands in your wallet automatically.",
      bank,
      account_name: accountName,
      account_number: accountNumber,
    },
  };
}

function walletTransactionsScreen(
  message: string,
  transactions: Array<{ id: string; title: string; description: string }> = [],
): Record<string, unknown> {
  return {
    screen: "WALLET_TRANSACTIONS",
    data: {
      results_message: message,
      transactions: listRows(transactions, "No transactions yet", "No wallet transactions yet."),
    },
  };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function errorScreen(screen: string, message: string): Record<string, unknown> {
  return { screen, data: { error_message: message } };
}

function identityMessage(reason: "missing" | "expired"): string {
  if (reason === "expired") return "This shopping session has expired. Open the DeeDyte menu again.";
  return "This WhatsApp number is not linked to one DeeDyte account. Add it as your profile phone, then try again.";
}

async function requireCustomer(
  token: string,
  customers: CustomerFlowStore,
): Promise<{ id: string } | { message: string }> {
  const id = await customers.customerId(token);
  if (id) return { id };
  return { message: identityMessage("missing") };
}

export async function handleFlowDataExchange(
  body: FlowExchangeBody,
  catalog: Catalog = databaseCatalog,
  customers: CustomerFlowStore = databaseCustomers,
): Promise<Record<string, unknown>> {
  if (body.action === "ping") return { data: { status: "active" } };

  const token = text(body.flow_token);
  const secret = process.env.WHATSAPP_FLOW_TOKEN_SECRET?.trim();
  const tokenOk = Boolean(token) && (!secret || token === secret || token.startsWith("shop-"));
  const data = body.data ?? {};
  if (typeof data.error === "string") {
    console.error(JSON.stringify({
      event: "whatsapp.flow_client_error",
      action: body.action ?? null,
      screen: body.screen ?? null,
      error: data.error,
      errorMessage: typeof data.error_message === "string" ? data.error_message : null,
    }));
    return { data: { acknowledged: true } };
  }
  if (!tokenOk) {
    if (body.action === "INIT" || body.action === "BACK") {
      return initError(token, "This signup session has expired. Open Start Shopping again.");
    }
    return signupError("This signup session has expired. Open Start Shopping again.");
  }
  const requested = flowAction(body);

  if (body.action === "BACK" || body.action === "INIT") {
    const opened = await initialScreen(token, customers);
    console.info(JSON.stringify({
      event: "whatsapp.flow_init",
      screen: opened.screen ?? null,
    }));
    return opened;
  }

  switch (requested) {
    case "GET_CATEGORIES":
      return getCategories(catalog);
    case "AI_PRODUCT_SEARCH":
      return searchProducts(data, catalog, token);
    case "GET_SUBCATEGORIES":
      return getSubcategories(text(data.category_id), catalog);
    case "CATEGORY_PRODUCT_SEARCH":
      return searchByCategory(text(data.category_id), text(data.subcategory_id), catalog);
    case "GET_PRODUCT_DETAILS":
      return getProductDetails(text(data.product_id), catalog);
    case "GET_PRODUCT_OPTIONS":
    case "GET_PRODUCT_CONFIGURATION":
      return getProductOptions(text(data.product_id), catalog);
    case "REFRESH_PRODUCT_OPTIONS":
      return refreshProductOptions(data, catalog);
    case "VALIDATE_PRODUCT_CONFIGURATION":
      return validateProductConfiguration(data, catalog);
    case "REFRESH_PRODUCT_QUANTITY":
      return refreshProductQuantity(data, catalog);
    case "VALIDATE_PRODUCT_QUANTITY":
      return validateProductQuantity(data, catalog);
    case "GET_DELIVERY_ADDRESS":
      return deliveryAddressScreen(data);
    case "GET_DELIVERY_CITIES":
      return deliveryAddressScreen(data);
    case "PREPARE_PURCHASE_SUMMARY":
      return purchaseSummaryScreen(data, catalog);
    case "PREPARE_CHECKOUT_LINK":
      return checkoutLinkScreen(token, data, catalog);
    case "GET_CUSTOMER_ORDERS":
      return customerOrders(token, customers);
    case "GET_CUSTOMER_ORDER":
    case "GET_ORDER_DETAILS":
      return customerOrder(token, text(data.order_id) || text(data.selected_order_id), customers);
    case "GET_CUSTOMER_RETURNS":
      return customerReturns(token, customers);
    case "GET_RETURN_DETAILS":
      return customerReturn(token, text(data.return_id) || text(data.selected_return_id), customers);
    case "GET_CUSTOMER_DISPUTES":
      return customerDisputes(token, customers);
    case "GET_DISPUTE_DETAILS":
      return customerDispute(token, text(data.dispute_id) || text(data.selected_dispute_id), customers);
    case "GET_WALLET_OVERVIEW":
      return walletOverview(token, customers);
    case "GET_WALLET_TRANSACTIONS":
      return walletTransactions(token, customers);
    case "GET_WALLET_CREDIT":
      return walletCredit(token, customers);
    case "GET_TRANSACTION_DETAILS":
      return customerTransaction(token, text(data.transaction_id) || text(data.selected_transaction_id), customers);
    case "REGISTER_CUSTOMER":
      return registerCustomer(token, data);
    default:
      console.error(JSON.stringify({
        event: "whatsapp.flow_unsupported_action",
        action: requested || null,
        screen: body.screen ?? null,
      }));
      return unsupportedAction(text(body.screen));
  }
}

const NAVIGATION_ACTIONS: Record<string, string> = {
  orders: "GET_CUSTOMER_ORDERS",
  returns: "GET_CUSTOMER_RETURNS",
  disputes: "GET_CUSTOMER_DISPUTES",
  wallet: "GET_WALLET_OVERVIEW",
  shop_by_category: "GET_CATEGORIES",
};

function namedAction(data: Record<string, unknown>): string {
  for (const key of ["action", "user_action"]) {
    const value = text(data[key]);
    if (value && value !== "data_exchange") return value;
  }
  return "";
}

function navigationAction(data: Record<string, unknown>): string {
  const selected = text(data.activities_navigation)
    || text(data.main_navigation)
    || text(data.explore_navigation)
    || text(data.activity);
  return NAVIGATION_ACTIONS[selected] ?? "";
}

function flowAction(body: FlowExchangeBody): string {
  const data = body.data ?? {};
  const named = namedAction(data);
  if (named) return named;
  const selected = navigationAction(data);
  if (selected) return selected;
  const screen = text(body.screen);
  if (screen === "SEARCH_PRODUCTS" || text(data.search_query)) return "AI_PRODUCT_SEARCH";
  if (screen === "ORDERS" || text(data.order_id) || text(data.selected_order_id)) return "GET_ORDER_DETAILS";
  if (screen === "RETURNS" || text(data.return_id) || text(data.selected_return_id)) return "GET_RETURN_DETAILS";
  if (screen === "DISPUTES" || text(data.dispute_id) || text(data.selected_dispute_id)) return "GET_DISPUTE_DETAILS";
  if (screen === "DELIVERY_SELECTION") return "GET_DELIVERY_ADDRESS";
  if (screen === "DELIVERY_ADDRESS") return "GET_DELIVERY_CITIES";
  if (screen === "PICKUP_CONFIRMATION") return "PREPARE_PURCHASE_SUMMARY";
  if (screen === "PURCHASE_SUMMARY") return "PREPARE_CHECKOUT_LINK";
  if (screen === "PRODUCT_DETAILS") return "GET_PRODUCT_CONFIGURATION";
  if (screen === "PRODUCT_CONFIGURATION") return "VALIDATE_PRODUCT_CONFIGURATION";
  if (screen === "SELECT_QUANTITY") return "VALIDATE_PRODUCT_QUANTITY";
  if (screen === "PRODUCT_RESULTS" || text(data.product_id)) return "GET_PRODUCT_DETAILS";
  if (screen === "SUBCATEGORY_SELECTION" || (text(data.category_id) && text(data.subcategory_id))) {
    return "CATEGORY_PRODUCT_SEARCH";
  }
  if (screen === "CATEGORY_SELECTION" || text(data.category_id)) return "GET_SUBCATEGORIES";
  if (screen === "SIGNUP") return "REGISTER_CUSTOMER";
  if (screen === "EXPLORE") return "GET_CATEGORIES";
  if (screen === "WALLET") return "GET_WALLET_TRANSACTIONS";
  if (screen === "WALLET_TRANSACTIONS" || text(data.transaction_id) || text(data.selected_transaction_id)) {
    return "GET_TRANSACTION_DETAILS";
  }
  return "";
}

function unsupportedAction(screen: string): Record<string, unknown> {
  if (screen === "ACTIVITIES") {
    return ordersScreen("That activity could not be opened. Go back and choose Orders, Returns, or Disputes.");
  }
  if (screen === "WELCOME") {
    return walletScreen("NGN 0", [{ id: "0", title: "Wallet unavailable", description: "That option could not be opened. Go back and choose Wallet again." }]);
  }
  if (screen === "WALLET") {
    return walletTransactionsScreen("That wallet step could not be completed. Go back and try again.");
  }
  if (screen === "WALLET_CREDIT") {
    return walletCreditScreen("Not available yet", "Not available yet", "Not available yet");
  }
  if (screen === "ORDERS" || screen === "ORDER_DETAILS") {
    return ordersScreen("That order could not be opened. Go back and try again.");
  }
  if (screen === "RETURNS" || screen === "RETURN_DETAILS") {
    return returnsScreen("That return could not be opened. Go back and try again.");
  }
  if (screen === "DISPUTES" || screen === "DISPUTE_DETAILS") {
    return disputesScreen("That dispute could not be opened. Go back and try again.");
  }
  if (screen === "WALLET_TRANSACTIONS" || screen === "TRANSACTION_DETAILS") {
    return walletTransactionsScreen("Transactions are unavailable right now. Go back and try again.");
  }
  return productResults("That step could not be completed. Try again.", []);
}

function signupError(message: string): Record<string, unknown> {
  return { screen: "SIGNUP", data: { error_message: message } };
}

function welcomeScreen(): Record<string, unknown> {
  return { screen: "WELCOME", data: {} };
}

function launchScreen(token: string): "WELCOME" | "SIGNUP" | null {
  if (token.startsWith("shop-w-")) return "WELCOME";
  if (token.startsWith("shop-s-")) return "SIGNUP";
  return null;
}

function initError(token: string, message: string): Record<string, unknown> {
  if (launchScreen(token) === "WELCOME") return welcomeScreen();
  return signupError(message);
}

async function initialScreen(token: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  try {
    const session = await resolveFlowSession(token);
    if (session?.screen === "WELCOME" || session?.customerId) return welcomeScreen();
    if (session?.screen === "SIGNUP") return { screen: "SIGNUP", data: { error_message: "" } };
    if (customers !== databaseCustomers) {
      const customerId = await customers.customerId(token);
      if (customerId) return welcomeScreen();
      return { screen: "SIGNUP", data: { error_message: "" } };
    }
    console.error(JSON.stringify({
      event: "whatsapp.flow_init_session_missing",
      launchScreen: launchScreen(token),
    }));
    return initError(token, "This signup session has expired. Open Start Shopping again.");
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_init_failed",
      error: error instanceof Error ? error.message : "init failed",
    }));
    return initError(token, "The shop could not be opened. Close this form and tap Start Shopping again.");
  }
}

async function registerCustomer(token: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = await registerWhatsAppCustomer(token, {
    firstName: data.first_name,
    lastName: data.last_name,
  });
  if (!result.ok) return signupError(result.message);
  return { screen: "WELCOME", data: {} };
}

async function getCategories(catalog: Catalog): Promise<Record<string, unknown>> {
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

function listMessage(
  items: Array<{ id: string }>,
  empty: string,
  ready: string,
): string {
  return items.length === 1 && items[0]?.id === "0" ? empty : ready;
}

async function customerOrders(token: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) return ordersScreen(customer.message);
  try {
    const orders = await customers.orders(customer.id);
    return ordersScreen(listMessage(orders, "You haven't placed any orders yet.", "Select an order to view its details."), orders);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_orders_failed",
      error: error instanceof Error ? error.message : "order lookup failed",
    }));
    return ordersScreen("Orders are unavailable right now.");
  }
}

async function customerOrder(token: string, orderId: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) return ordersScreen(customer.message);
  if (!orderId || orderId === "0") {
    return customerOrders(token, customers);
  }
  try {
    const order = await customers.order(customer.id, orderId);
    if (!order) {
      const orders = await customers.orders(customer.id);
      return ordersScreen("That order is not on this account.", orders);
    }
    return { screen: "ORDER_DETAILS", data: order };
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_order_failed",
      error: error instanceof Error ? error.message : "order lookup failed",
    }));
    return customerOrders(token, customers);
  }
}

async function customerReturns(token: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) return returnsScreen(customer.message);
  try {
    const returns = await customers.returns(customer.id);
    return returnsScreen(listMessage(returns, "You don't have any return requests.", "Select a return to view its details."), returns);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_returns_failed",
      error: error instanceof Error ? error.message : "return lookup failed",
    }));
    return returnsScreen("Returns are unavailable right now.");
  }
}

async function customerReturn(token: string, returnId: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) return returnsScreen(customer.message);
  if (!returnId || returnId === "0") return customerReturns(token, customers);
  try {
    const request = await customers.returnRequest(customer.id, returnId);
    if (!request) {
      const returns = await customers.returns(customer.id);
      return returnsScreen("That return is not on this account.", returns);
    }
    return { screen: "RETURN_DETAILS", data: request };
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_return_failed",
      error: error instanceof Error ? error.message : "return lookup failed",
    }));
    return customerReturns(token, customers);
  }
}

async function customerDisputes(token: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) return disputesScreen(customer.message);
  try {
    const disputes = await customers.disputes(customer.id);
    return disputesScreen(listMessage(disputes, "You don't have any disputes.", "Select a dispute to view its details."), disputes);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_disputes_failed",
      error: error instanceof Error ? error.message : "dispute lookup failed",
    }));
    return disputesScreen("Disputes are unavailable right now.");
  }
}

async function customerDispute(token: string, disputeId: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) return disputesScreen(customer.message);
  if (!disputeId || disputeId === "0") return customerDisputes(token, customers);
  try {
    const dispute = await customers.dispute(customer.id, disputeId);
    if (!dispute) {
      const disputes = await customers.disputes(customer.id);
      return disputesScreen("That dispute is not on this account.", disputes);
    }
    return { screen: "DISPUTE_DETAILS", data: dispute };
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_dispute_failed",
      error: error instanceof Error ? error.message : "dispute lookup failed",
    }));
    return customerDisputes(token, customers);
  }
}

async function walletOverview(token: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) {
    return walletScreen("NGN 0", [{ id: "0", title: "Account not linked", description: customer.message }]);
  }
  try {
    const wallet = await customers.wallet(customer.id);
    return walletScreen(wallet.balance, wallet.transactions);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_wallet_failed",
      error: error instanceof Error ? error.message : "wallet lookup failed",
    }));
    return walletScreen("NGN 0", [{ id: "0", title: "Wallet unavailable", description: "Wallet is unavailable right now." }]);
  }
}

async function walletCredit(token: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) {
    return walletCreditScreen("Not available yet", "Not available yet", customer.message);
  }
  try {
    const funding = await customers.walletFunding(customer.id);
    return walletCreditScreen(funding.bank, funding.accountName, funding.accountNumber);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_wallet_credit_failed",
      error: error instanceof Error ? error.message : "wallet funding lookup failed",
    }));
    return walletCreditScreen("Not available yet", "Not available yet", "Not available yet");
  }
}

async function walletTransactions(token: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) return walletTransactionsScreen(customer.message);
  try {
    const transactions = await customers.transactions(customer.id);
    return walletTransactionsScreen(
      listMessage(transactions, "No wallet transactions yet.", "Select a transaction to view its details."),
      transactions,
    );
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_wallet_transactions_failed",
      error: error instanceof Error ? error.message : "transaction lookup failed",
    }));
    return walletTransactionsScreen("Transactions are unavailable right now.");
  }
}

async function customerTransaction(token: string, transactionId: string, customers: CustomerFlowStore): Promise<Record<string, unknown>> {
  const customer = await requireCustomer(token, customers);
  if ("message" in customer) return walletTransactionsScreen(customer.message);
  if (!transactionId || transactionId === "0") return walletTransactions(token, customers);
  try {
    const transaction = await customers.transaction(customer.id, transactionId);
    if (!transaction) {
      const transactions = await customers.transactions(customer.id);
      return walletTransactionsScreen("That transaction is not on this account.", transactions);
    }
    return { screen: "TRANSACTION_DETAILS", data: transaction };
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_transaction_failed",
      error: error instanceof Error ? error.message : "transaction lookup failed",
    }));
    return walletTransactions(token, customers);
  }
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

function pickupConfirmationScreen(data: Record<string, unknown>, errorMessage = ""): Record<string, unknown> {
  return {
    screen: "PICKUP_CONFIRMATION",
    data: {
      product_id: text(data.product_id),
      variant_id: text(data.variant_id),
      quantity: text(data.quantity) || "1",
      error_message: errorMessage,
    },
  };
}

function moneyLabel(amount: number | null): string {
  return money("NGN", amount);
}

async function purchaseDetails(
  data: Record<string, unknown>,
  catalog: Catalog,
): Promise<
  | { ok: true; productId: string; variantId: string; quantity: number; productName: string; selectedOptions: string; unitPrice: number | null; totalPrice: number | null; inventoryId: string; location: string }
  | { ok: false; message: string }
> {
  const productId = text(data.product_id);
  const product = productId ? await catalog.product(productId) : null;
  if (!product) return { ok: false, message: "That product is no longer available." };

  const validated = await validateFlowProductConfiguration({
    productId,
    variantId: data.variant_id,
    quantity: data.quantity ?? "1",
  });
  if (!validated.ok && !validated.detailMissing) return { ok: false, message: validated.message };

  const quantity = validated.ok
    ? validated.selection.quantity
    : Math.max(1, Math.trunc(Number(text(data.quantity) || "1")) || 1);
  const unitFromLabel = Number(String(product.product_price).replace(/[^\d.]/g, ""));
  const unitPrice = validated.ok
    ? validated.selection.unitPrice
    : Number.isFinite(unitFromLabel) ? unitFromLabel : null;
  const shop = await loadProductShop(productId).catch(() => null);
  return {
    ok: true,
    productId,
    variantId: validated.ok ? (validated.selection.variantId || "none") : (text(data.variant_id) || "none"),
    quantity,
    productName: product.product_name,
    selectedOptions: validated.ok ? (validated.selection.variantLabel || "Standard") : "Standard",
    unitPrice,
    totalPrice: unitPrice != null ? unitPrice * quantity : null,
    inventoryId: validated.ok ? validated.selection.inventoryId : "",
    location: shop?.location || product.vendor_location || "",
  };
}

async function purchaseSummaryScreen(
  data: Record<string, unknown>,
  catalog: Catalog,
  errorMessage = "",
): Promise<Record<string, unknown>> {
  const details = await purchaseDetails(data, catalog);
  if (!details.ok) return pickupConfirmationScreen(data, details.message);
  return {
    screen: "PURCHASE_SUMMARY",
    data: {
      product_id: details.productId,
      variant_id: details.variantId,
      quantity: String(details.quantity),
      product_name: details.productName,
      selected_options: details.selectedOptions,
      quantity_label: `Quantity: ${details.quantity}`,
      unit_price_label: `Unit price: ${moneyLabel(details.unitPrice)}`,
      total_price_label: `Total: ${moneyLabel(details.totalPrice)}`,
      delivery_label: "Pickup from vendor",
      location_label: details.location ? `Pickup: ${details.location}` : "Pickup from the vendor",
      error_message: errorMessage,
    },
  };
}

async function checkoutLinkScreen(
  token: string,
  data: Record<string, unknown>,
  catalog: Catalog,
): Promise<Record<string, unknown>> {
  const details = await purchaseDetails(data, catalog);
  if (!details.ok) return pickupConfirmationScreen(data, details.message);

  const session = await resolveFlowSession(token).catch(() => null);
  const phone = session?.phone || session?.bsuid || "";
  let linkId = "";
  try {
    if (phone) linkId = await issueCheckoutLink(phone);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_checkout_link_issue_failed",
      error: error instanceof Error ? error.message : "issue failed",
    }));
    return purchaseSummaryScreen(data, catalog, "Checkout could not be opened just now. Please try again.");
  }

  const extra = checkoutSelectionQuery({
    quantity: details.quantity,
    variantId: details.variantId !== "none" ? details.variantId : "",
    inventoryId: details.inventoryId,
  });
  const destination = `${siteOrigin()}/checkouts?choice=pickup&product=${encodeURIComponent(details.productId)}${extra}`;
  let checkoutUrl = destination;
  try {
    const buyer = await buyerFromWhatsApp({
      phone: session?.phone ?? "",
      bsuid: session?.bsuid ?? "",
    });
    checkoutUrl = await authenticatedWhatsAppUrl(phone, checkoutUrlWithBuyer(destination, buyer, linkId));
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_checkout_url_failed",
      error: error instanceof Error ? error.message : "url failed",
    }));
    checkoutUrl = checkoutUrlWithBuyer(destination, {
      fname: "",
      lname: "",
      email: "",
      phone,
    }, linkId);
  }

  return {
    screen: "CHECKOUT_LINK",
    data: {
      checkout_url: checkoutUrl,
      product_name: details.productName,
      total_price_label: `Total: ${moneyLabel(details.totalPrice)}`,
    },
  };
}

function deliveryAddressScreen(data: Record<string, unknown>): Record<string, unknown> {
  const productId = text(data.product_id);
  if (!productId || productId === "0") {
    return productResults("Select a product from the list.", []);
  }
  const state = matchNigeriaState(text(data.state));
  return {
    screen: "DELIVERY_ADDRESS",
    data: {
      product_id: productId,
      variant_id: text(data.variant_id),
      quantity: text(data.quantity) || "1",
      states: nigeriaStateOptions(),
      cities: nigeriaCityOptions(state),
      address_line_1: text(data.address_line_1),
      address_line_2: text(data.address_line_2),
      address_line_3: text(data.address_line_3),
      state,
      city: "",
    },
  };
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

async function getProductOptions(productId: string, catalog: Catalog): Promise<Record<string, unknown>> {
  if (!productId || productId === "0") {
    return productResults("Select a product from the list.", []);
  }
  try {
    const product = await catalog.product(productId);
    if (!product) return productResults("That product is no longer available.", []);
    if (catalog.productOptions) {
      const options = await catalog.productOptions(productId, product);
      if (options) return options;
    }
    const loaded = await flowProductConfigurationScreen(productId, product);
    if (loaded) return loaded;
    return {
      screen: "PRODUCT_CONFIGURATION",
      data: {
        product_id: productId,
        product_name: product.product_name,
        product_price: product.product_price,
        product_description: product.product_description,
        product_image_base64: product.product_image_base64,
        stock_label: "Quantity available at checkout",
        error_message: "",
        has_variants: false,
        has_options: false,
        has_quantity: false,
        options_heading: "",
        options_hint: "",
        price_hint: "",
        total_label: "",
        variants: [{ id: "none", title: "Standard" }],
        quantities: [{ id: "1", title: "1" }, { id: "2", title: "2" }, { id: "3", title: "3" }],
        variant_id: "none",
        quantity: "1",
      },
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_product_options_failed",
      error: error instanceof Error ? error.message : "product options failed",
    }));
    return productResults("Those product options could not be opened. Try again.", []);
  }
}

function optionSelection(data: Record<string, unknown>) {
  return {
    variantId: data.variant_id,
    quantity: data.quantity,
  };
}

async function refreshProductOptions(
  data: Record<string, unknown>,
  catalog: Catalog,
): Promise<Record<string, unknown>> {
  const productId = text(data.product_id);
  const product = productId ? await catalog.product(productId) : null;
  if (!product) return productResults("That product is no longer available.", []);
  const loaded = await flowProductConfigurationScreen(productId, product, "", optionSelection(data));
  return loaded ?? productResults("Those product options could not be opened. Try again.", []);
}

async function validateProductConfiguration(
  data: Record<string, unknown>,
  catalog: Catalog,
): Promise<Record<string, unknown>> {
  const productId = text(data.product_id);
  const product = productId ? await catalog.product(productId) : null;
  if (!product) return productResults("That product is no longer available.", []);
  const validated = await validateFlowProductConfiguration({
    productId,
    variantId: data.variant_id,
    quantity: "1",
    submittedPrice: data.unit_price ?? data.price,
  });
  if (!validated.ok) {
    const retry = await flowProductConfigurationScreen(productId, product, validated.message, optionSelection(data));
    return retry ?? productResults(validated.message, []);
  }
  const quantityScreen = await flowProductQuantityScreen(productId, validated.selection.variantId || "none", "1");
  return quantityScreen ?? productResults("Those product options could not be opened. Try again.", []);
}

async function refreshProductQuantity(
  data: Record<string, unknown>,
  catalog: Catalog,
): Promise<Record<string, unknown>> {
  const productId = text(data.product_id);
  const product = productId ? await catalog.product(productId) : null;
  if (!product) return productResults("That product is no longer available.", []);
  const loaded = await flowProductQuantityScreen(productId, data.variant_id, data.quantity);
  return loaded ?? productResults("Those product options could not be opened. Try again.", []);
}

async function validateProductQuantity(
  data: Record<string, unknown>,
  catalog: Catalog,
): Promise<Record<string, unknown>> {
  const productId = text(data.product_id);
  const product = productId ? await catalog.product(productId) : null;
  if (!product) return productResults("That product is no longer available.", []);
  const validated = await validateFlowProductConfiguration({
    productId,
    ...optionSelection(data),
    submittedPrice: data.unit_price ?? data.price,
  });
  if (validated.ok) return validated.confirmation;
  const retry = await flowProductQuantityScreen(productId, data.variant_id, data.quantity, validated.message);
  return retry ?? productResults(validated.message, []);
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
      userAction: typeof data.user_action === "string" ? data.user_action : null,
      screen: body.screen ?? null,
      dataKeys: Object.keys(data),
    }));
    const flowResponse = await handleFlowDataExchange(body);
    const dataKeys = flowResponse.data && typeof flowResponse.data === "object"
      ? Object.keys(flowResponse.data as Record<string, unknown>)
      : [];
    console.info(JSON.stringify({
      event: "whatsapp.flow_response",
      action: body.action ?? null,
      version: typeof body.version === "string" ? body.version : null,
      screen: flowResponse.screen ?? null,
      dataKeys,
      hasVersionField: Object.prototype.hasOwnProperty.call(flowResponse, "version"),
    }));
    const encrypted = encryptFlowResponse(
      flowResponse,
      decrypted.aesKey,
      decrypted.initialVector,
    );
    console.info(JSON.stringify({
      event: "whatsapp.flow_response_encrypted",
      action: body.action ?? null,
      screen: flowResponse.screen ?? null,
      status: 200,
      contentType: "text/plain",
      encryptedChars: encrypted.length,
    }));
    response.status(200).type("text/plain").send(encrypted);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_exchange_failed",
      error: error instanceof Error ? error.message : "decrypt failed",
    }));
    response.sendStatus(421);
  }
}
