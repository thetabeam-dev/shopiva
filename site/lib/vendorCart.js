"use client";

/**
 * Vendor cart API + helpers
 *
 * Web port of the app's vendor carts (`deedyte/src/utils/vendorOrderCart.js`,
 * `api/buyer.js`): every shop has its own cart, stored server-side in
 * `vendor_order_items` and reached through `/buyer/vendor-order`. The same
 * endpoints back the mobile app, so a cart started on one device shows on the
 * other.
 *
 * @module lib/vendorCart
 */

import { API_BACKEND, buyerAuthHeaders } from "../reusables/shopBackendAuth";

/** Fired after any vendor-cart change so the header badge can refresh */
export const VENDOR_CART_EVENT = "deedyte-vendor-cart-updated";

export function notifyVendorCartUpdated() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(VENDOR_CART_EVENT));
}

/** Error carrying the HTTP status (401 = signed out) */
export class VendorCartError extends Error {
  /** @param {string} message @param {number} status */
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown }} [options]
 * @returns {Promise<Record<string, any>>}
 */
async function request(path, { method = "GET", body } = {}) {
  const res = await fetch(`${API_BACKEND}${path}`, {
    method,
    headers: buyerAuthHeaders(),
    credentials: "include",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data?.error || data?.message;
    throw new VendorCartError(
      typeof message === "string" && message.trim() ? message : `Request failed (${res.status})`,
      res.status,
    );
  }
  return data;
}

/**
 * @typedef {Object} VendorCartLine
 * @property {string} key
 * @property {number} cartItemId
 * @property {number} shopId
 * @property {string} shopName
 * @property {string | null} shopLogo
 * @property {string | null} shopSlug
 * @property {number} productId
 * @property {number} inventoryId
 * @property {string} variantLabel
 * @property {string} title
 * @property {string} image
 * @property {number} unitPrice
 * @property {number} qty
 */

/** @param {Record<string, any>} data @returns {VendorCartLine[]} */
const linesFrom = (data) => (Array.isArray(data?.lines) ? data.lines : []);

/**
 * Lines of every vendor cart, or of one shop when `shopId` is given.
 * `GET /buyer/vendor-order[?shopId=]`
 * @param {number} [shopId]
 * @returns {Promise<VendorCartLine[]>}
 */
export async function fetchVendorCartLines(shopId) {
  const id = Number(shopId) || 0;
  return linesFrom(await request(`/buyer/vendor-order${id > 0 ? `?shopId=${id}` : ""}`));
}

/**
 * Add (or update) a line. `POST /buyer/vendor-order`
 * @param {{ shopId: number, productId: number, inventoryId?: number, qty?: number, unitPrice?: number, variantLabel?: string }} line
 * @returns {Promise<VendorCartLine[]>} that shop's lines after the change
 */
export async function addVendorCartLine(line) {
  const data = await request("/buyer/vendor-order", {
    method: "POST",
    body: {
      shop_id: line.shopId,
      product_id: line.productId,
      inventory_id: line.inventoryId,
      quantity: line.qty ?? 1,
      unit_price: line.unitPrice,
      variant_label: line.variantLabel,
    },
  });
  notifyVendorCartUpdated();
  return linesFrom(data);
}

/**
 * `PATCH /buyer/vendor-order/:lineId`
 * @param {number} lineId
 * @param {number} quantity
 * @returns {Promise<VendorCartLine[]>} that shop's lines after the change
 */
export async function setVendorCartQty(lineId, quantity) {
  const data = await request(`/buyer/vendor-order/${encodeURIComponent(String(lineId))}`, {
    method: "PATCH",
    body: { quantity },
  });
  notifyVendorCartUpdated();
  return linesFrom(data);
}

/**
 * `DELETE /buyer/vendor-order/:lineId`
 * @param {number} lineId
 * @returns {Promise<VendorCartLine[]>} that shop's lines after the change
 */
export async function removeVendorCartLine(lineId) {
  const data = await request(`/buyer/vendor-order/${encodeURIComponent(String(lineId))}`, {
    method: "DELETE",
  });
  notifyVendorCartUpdated();
  return linesFrom(data);
}

/** Empty one shop's cart. `DELETE /buyer/vendor-order/shop/:shopId` @param {number} shopId */
export async function clearVendorCart(shopId) {
  await request(`/buyer/vendor-order/shop/${encodeURIComponent(String(shopId))}`, { method: "DELETE" });
  notifyVendorCartUpdated();
}

// ============================================================================
// DERIVED VALUES
// ============================================================================

/** @param {VendorCartLine} line */
export function lineTotal(line) {
  return Math.max(0, Number(line?.unitPrice) || 0) * Math.max(1, Number(line?.qty) || 1);
}

/** @param {VendorCartLine[]} lines */
export function cartSubtotal(lines) {
  return (Array.isArray(lines) ? lines : []).reduce((sum, line) => sum + lineTotal(line), 0);
}

const PREVIEW_LIMIT = 8;

/**
 * @typedef {Object} VendorCartGroup
 * @property {number} shopId
 * @property {string} shopName
 * @property {string} shopLogo
 * @property {string | null} shopSlug
 * @property {number} itemCount
 * @property {number} subtotal
 * @property {{ key: string, uri: string, price: number }[]} previews
 * @property {VendorCartLine[]} lines
 */

/**
 * One group per shop, biggest subtotal first (same as the app's `groupByShop`).
 * @param {VendorCartLine[]} lines
 * @returns {VendorCartGroup[]}
 */
export function groupByShop(lines) {
  /** @type {Map<number, VendorCartGroup>} */
  const map = new Map();
  for (const line of Array.isArray(lines) ? lines : []) {
    const shopId = Number(line?.shopId) || 0;
    if (!(shopId > 0)) continue;
    const uri = String(line?.image ?? "").trim();
    const preview = uri
      ? { key: String(line.cartItemId ?? line.key), uri, price: Math.max(0, Number(line.unitPrice) || 0) }
      : null;
    const qty = Math.max(1, Number(line?.qty) || 1);
    const existing = map.get(shopId);
    if (existing) {
      existing.lines.push(line);
      existing.itemCount += qty;
      existing.subtotal += lineTotal(line);
      if (preview && existing.previews.length < PREVIEW_LIMIT) existing.previews.push(preview);
      if (!existing.shopLogo) existing.shopLogo = String(line?.shopLogo ?? "").trim();
      if (!existing.shopSlug) existing.shopSlug = line?.shopSlug || null;
      if (!existing.shopName || existing.shopName === "Vendor") {
        existing.shopName = String(line?.shopName ?? "Vendor").trim() || "Vendor";
      }
    } else {
      map.set(shopId, {
        shopId,
        shopName: String(line?.shopName ?? "Vendor").trim() || "Vendor",
        shopLogo: String(line?.shopLogo ?? "").trim(),
        shopSlug: line?.shopSlug || null,
        itemCount: qty,
        subtotal: lineTotal(line),
        previews: preview ? [preview] : [],
        lines: [line],
      });
    }
  }
  return [...map.values()].sort((a, b) => b.subtotal - a.subtotal);
}

/** @param {number} value */
export function formatNaira(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

/** @param {string} url */
export const isVideoUrl = (url) => /\.(mp4|webm|mov|m4v|ogv|ogg|avi|mkv)(\?|#|$)/i.test(String(url || ""));
