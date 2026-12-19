"use client";

/**
 * Buyer Activities Data
 *
 * Fetching + mapping helpers for the customer Activities area
 * (orders, returns and disputes). Mirrors the data shapes used by the
 * `/orders` and `/disputes` pages so the cards show the same information.
 *
 * @module lib/buyerActivities
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { formatDisplayDate } from "./formatDisplayDate";
import { formatNaira } from "./vendorCart";
import {
  describeDeliveryWindow,
  describeEscrow,
  formatShippingAddress,
  parseEventMeta,
  returnThemeFor,
} from "./orderDetailUi";
import { API_BACKEND, buyerAuthHeaders } from "../reusables/shopBackendAuth";
import { useActivityLiveTick } from "./useActivityLiveTick";

/** Bumps when the customer signs in, so a WhatsApp order link can reload after the auth modal. */
function useCustomerSessionTick() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((value) => value + 1);
    window.addEventListener("customer-session", bump);
    return () => window.removeEventListener("customer-session", bump);
  }, []);
  return tick;
}

// ============================================================================
// CONSTANTS
// ============================================================================

/** Pickup orders reveal the shop phone once the order is ready */
const PICKUP_READY_STATUSES = new Set(["order_shipping", "order_out_for_delivery", "order_delivered"]);

/** Placeholder thumbnail until orders expose product imagery */
export const ORDER_THUMB =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#e6f4ee"/><path fill="#00926e" opacity=".55" d="M30 38h36l-3 26H33zm6-8a12 12 0 0 1 24 0v4h-4v-4a8 8 0 0 0-16 0v4h-4z"/></svg>`
  );

/** Placeholder thumbnail for disputes */
export const DISPUTE_THUMB =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#fdf3e3"/><path fill="#b45309" opacity=".7" d="M48 24 74 70H22zm-3 18v14h6V42zm0 18v6h6v-6z"/></svg>`
  );

/** Where dispute details are handled today */
export const MOBILE_APP_DOWNLOAD_URL = "https://play.google.com/store/apps";

// ============================================================================
// ORDER MAPPING
// ============================================================================

/**
 * @param {unknown} st - Raw status from the API
 * @returns {"waiting"|"delivered"|"canceled"|"returned"}
 */
function normalizeCardStatus(st) {
  const s = String(st || "").toLowerCase();
  if (s.includes("cancel")) return "canceled";
  if (s.includes("return")) return "returned";
  if (s.includes("out_for")) return "waiting";
  if (s.includes("deliver") || s.includes("complete") || s.includes("confirmed")) return "delivered";
  return "waiting";
}

/**
 * @param {Record<string, any>} row - `/buyer/orders` row
 * @returns {object} Card model
 */
function mapApiRowToOrder(row) {
  const status = normalizeCardStatus(row.status);
  const id = String(row.order_id);
  const dateIso = row.date ? new Date(row.date).toISOString() : null;
  const qty = Number(row.qty) > 0 ? Number(row.qty) : 1;
  return {
    id,
    orderNo: id,
    title: row.product || "Order",
    thumb: ORDER_THUMB,
    status,
    statusKey: String(row.status ?? "").trim().toLowerCase(),
    qty,
    variation: qty > 1 ? `Qty: ${qty}` : undefined,
    dateIso,
  };
}

/**
 * @param {string} status
 * @returns {string}
 */
export function orderStatusLabel(status) {
  switch (status) {
    case "waiting":
      return "Waiting to be shipped";
    case "delivered":
      return "Delivered";
    case "canceled":
      return "Canceled";
    case "returned":
      return "Returned";
    default:
      return String(status);
  }
}

/**
 * Label + value pair describing the order's date information
 * @param {object} order - Card model from {@link mapApiRowToOrder}
 * @returns {{ label: string, value: string }}
 */
export function describeOrderDate(order) {
  if (!order.dateIso) return { label: "Date", value: "—" };
  switch (order.status) {
    case "waiting":
      return { label: "Ordered", value: formatDisplayDate(order.dateIso) };
    case "delivered":
      return { label: "Delivered", value: formatDisplayDate(order.dateIso) };
    case "canceled":
      return { label: "Canceled", value: formatDisplayDate(order.dateIso) };
    case "returned":
      return { label: "Return completed", value: formatDisplayDate(order.dateIso) };
    default:
      return { label: "Date", value: formatDisplayDate(order.dateIso) };
  }
}

/** Funds auto-release to the vendor this long after the buyer confirms delivery (same as the app) */
const PAYOUT_HOLD_MS = 24 * 60 * 60 * 1000;

/**
 * When escrow auto-releases funds: latest `order_confirmed` event (else last update) + 24h
 * @param {Record<string, any>[]} events - Order events
 * @param {unknown} updatedAt - Order `updated_at`
 * @returns {number} Epoch ms, or NaN when unknown
 */
function releaseDeadlineMs(events, updatedAt) {
  const confirmedAt = events
    .filter((e) => String(e?.stage ?? "") === "order_confirmed")
    .map((e) => new Date(e.created_at).getTime())
    .filter(Number.isFinite)
    .reduce((max, t) => Math.max(max, t), NaN);
  const start = Number.isFinite(confirmedAt) ? confirmedAt : new Date(updatedAt).getTime();
  return Number.isFinite(start) ? start + PAYOUT_HOLD_MS : NaN;
}

/**
 * Banner text for a cancelled order / return, as the app words it for the customer
 * @param {Record<string, any>[]} events - Order or return events
 * @param {"order"|"return"} noun
 * @returns {string}
 */
function describeCancellation(events, noun) {
  const cancelEvent = [...events].reverse().find((e) => {
    const stage = String(e?.stage ?? "").toLowerCase();
    const type = String(e?.event_type ?? "").toLowerCase();
    return stage.includes("cancel") || type === "cancellation";
  });
  const meta = parseEventMeta(cancelEvent?.meta);
  const actor = String(cancelEvent?.actor_type ?? "").toLowerCase();
  const by =
    meta.cancelled_by === "vendor" || meta.cancelled_by === "customer"
      ? String(meta.cancelled_by)
      : actor === "vendor" || actor === "customer"
        ? actor
        : "";
  if (by === "customer") return `You cancelled this ${noun}. No further actions are available.`;
  if (by === "vendor") return `The vendor cancelled this ${noun}. No further actions are available.`;
  return `This ${noun} has been cancelled. No further actions are available.`;
}

/**
 * @param {Record<string, any>} data - `/buyer/orders/:id` payload (`{ order, order_items, order_events, shop, ... }`)
 * @returns {object} Detail model for the order detail panel (mirrors the mobile app's order screen)
 */
function mapApiRowToOrderDetail(data) {
  const row = data.order && typeof data.order === "object" ? data.order : data;
  const items = Array.isArray(data.order_items) ? data.order_items : [];
  const events = Array.isArray(data.order_events) ? data.order_events : [];
  const shop = data.shop && typeof data.shop === "object" ? data.shop : {};

  const statusKey = String(row.fulfillment_status ?? row.status ?? "").trim().toLowerCase();
  const rawPayment = String(row.payment_status ?? "").trim().toLowerCase();
  const payKey =
    rawPayment === "refunded"
      ? "refunded"
      : rawPayment === "cancelled" || rawPayment === "canceled"
        ? "cancelled"
        : rawPayment === "success" || rawPayment === "paid"
          ? "paid"
          : "unpaid";
  const cardStatus = normalizeCardStatus(statusKey);
  const isPickup = row.is_pickup === true || row.buyer_fulfillment === "pickup";

  // Items (falls back to the single-line summary used by `/buyer/orders`)
  const lines = items.length
    ? items.map((item, i) => {
        const units = Number(item.units ?? item.qty ?? 1) || 1;
        const unit = Number(item.unit_price) || 0;
        return {
          id: String(item.id ?? i),
          name: String(item.product?.name ?? "—"),
          thumb: item.product?.thumbnail_url ? String(item.product.thumbnail_url) : ORDER_THUMB,
          qty: units,
          price: unit * (Number(item.qty ?? 1) || 1),
          total: Number(item.total_price) || unit * units,
        };
      })
    : [
        {
          id: "0",
          name: row.product || "—",
          thumb: ORDER_THUMB,
          qty: Number(row.qty) > 0 ? Number(row.qty) : 1,
          price: Number(row.amount) || 0,
          total: Number(row.amount) || 0,
        },
      ];

  // Payment summary (same maths as the app)
  const subtotal = lines.reduce((sum, line) => sum + line.total, 0);
  const shippingPending =
    ["", "unpaid", "payment_received"].includes(statusKey) && !(Number(row.shipping_fee) > 0);
  const shipping = shippingPending ? 0 : Number(row.shipping_fee) || 0;
  const subsidy = Math.max(0, Number(row.shipping_subsidy) || 0);
  const discount = Math.max(0, Number(row.discount_amount) || 0);
  const escrowFee = Number(row.escrow_fee) || 0;
  const totalBefore = subtotal + escrowFee + shipping;
  const total = Math.max(0, totalBefore - discount - subsidy);

  // Latest vendor-provided pickup station
  let pickupStation = "";
  for (let i = events.length - 1; i >= 0 && !pickupStation; i -= 1) {
    pickupStation = String(parseEventMeta(events[i]?.meta).pickup_station_address ?? "").trim();
  }

  // Shop card
  const location = parseShopLocation(shop.location);
  const phoneVisible = Boolean(row.reveal_pickup_phone) || (isPickup && PICKUP_READY_STATUSES.has(statusKey));
  const phone = phoneVisible
    ? String(shop.contactphone || shop.contactPhone || shop.owner?.phone || "").trim()
    : "";

  return {
    id: String(row.order_id ?? row.id),
    number: String(row.order_id ?? row.id ?? "").replace(/^ORD-/i, ""),
    reference: String(row.id ?? row.order_id ?? "").slice(0, 8),
    createdAt: row.created_at || row.date || null,
    status: cardStatus,
    statusKey,
    payKey,
    isPickup,
    awaitingPayment: statusKey === "order_accepted" && rawPayment === "unpaid",
    lines,
    payment: {
      subtotal,
      escrowFee,
      discount,
      promoLabel: String(row.promo_name ?? "").trim(),
      shippingPending,
      shipping,
      subsidy,
      totalBefore,
      total,
    },
    delivery: {
      address: formatShippingAddress(row.shipping_address),
      method: isPickup
        ? "Customer pickup"
        : String(row.shipping_method || "").split("_").join(" ") || "Awaiting shipment",
      eta: describeDeliveryWindow(row.estimated_delivery_date),
      courier: String(row.tracking_number || "Awaiting shipment"),
      pickupStation,
    },
    // The app's escrow card (cancelled banner + cancel / dispute buttons) shows once there are 2+ events
    showEscrowCard: events.length > 1,
    cancelled: statusKey === "order_cancelled",
    cancelMessage: statusKey === "order_cancelled" ? describeCancellation(events, "order") : "",
    dispute: data.dispute && typeof data.dispute === "object" ? { id: String(data.dispute.id ?? "") } : null,
    orderId: Number(row.order_id ?? row.id) || null,
    releaseAtMs: releaseDeadlineMs(events, row.updated_at),
    escrow:
      events.length > 1 && payKey === "paid"
        ? describeEscrow(row.escrow_status, formatNaira(Number(row.total_paid ?? row.amount_paid) || 0))
        : null,
    shop: {
      name: String(shop.name ?? "Shop"),
      meta: [location.city, location.state, location.country].filter(Boolean).join(", ") || "Shop location unavailable",
      phone,
      ownerId: shop.owner?.id ?? shop.ownerid ?? shop.owner ?? null,
    },
  };
}

/**
 * @param {unknown} raw - Shop `location` (object, JSON string or plain address)
 * @returns {{ city: string, state: string, country: string }}
 */
function parseShopLocation(raw) {
  let loc = raw;
  if (typeof loc === "string") {
    try {
      loc = loc.trim().startsWith("{") ? JSON.parse(loc) : {};
    } catch {
      loc = {};
    }
  }
  const pick = (keys) => {
    for (const key of keys) {
      const value = loc && typeof loc === "object" ? loc[key] : "";
      if (value != null && String(value).trim()) return String(value).trim();
    }
    return "";
  };
  return {
    city: pick(["city", "town", "locality"]),
    state: pick(["state", "region", "province", "stateName"]),
    country: pick(["country", "countryName"]),
  };
}

// ============================================================================
// RETURN MAPPING
// ============================================================================

/**
 * Filter group for a return status
 * @param {string} statusKey
 * @returns {"pending"|"active"|"delivered"|"canceled"}
 */
function returnGroup(statusKey) {
  if (statusKey.includes("cancel")) return "canceled";
  if (statusKey === "return_delivered" || statusKey === "return_confirmed") return "delivered";
  if (statusKey === "return_initiated" || !statusKey) return "pending";
  return "active";
}

/**
 * @param {Record<string, any>} row - `/buyer/returns` row
 * @returns {object} Card model
 */
function mapApiRowToReturn(row) {
  const id = String(row.return_id ?? row.id);
  const statusKey = String(row.status ?? "").trim().toLowerCase();
  return {
    id,
    returnNo: id,
    orderNo: String(row.order_id ?? ""),
    title: row.product || "Return",
    thumb: ORDER_THUMB,
    statusKey,
    theme: returnThemeFor(statusKey),
    group: returnGroup(statusKey),
    qty: Number(row.qty) > 0 ? Number(row.qty) : 1,
    amount: Number(row.amount) || 0,
    dateIso: row.date ? new Date(row.date).toISOString() : null,
  };
}

/**
 * @param {Record<string, any>} data - `/buyer/returns/:id` payload (`{ return, return_items, return_events, shop, ... }`)
 * @returns {object} Detail model for the return detail panel (mirrors the app's return screen)
 */
function mapApiRowToReturnDetail(data) {
  const row = data.return && typeof data.return === "object" ? data.return : data;
  const items = Array.isArray(data.return_items) ? data.return_items : [];
  const events = Array.isArray(data.return_events) ? data.return_events : [];
  const shop = data.shop && typeof data.shop === "object" ? data.shop : {};
  const statusKey = String(row.status ?? "").trim().toLowerCase();

  const lines = items.map((item, i) => {
    const units = Number(item.units ?? item.qty ?? 1) || 1;
    const unit = Number(item.unit_price) || 0;
    return {
      id: String(item.id ?? item.item_id ?? i),
      name: String(item.product?.name ?? item.name ?? "—"),
      thumb: item.product?.thumbnail_url ? String(item.product.thumbnail_url) : ORDER_THUMB,
      qty: units,
      price: unit * (Number(item.qty ?? 1) || 1),
      total: Number(item.total_price) || unit * units,
    };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.total, 0);
  const shipping = Number(row.return_shipping_fee || row.shipping_fee || 0) || 0;

  const cancelEvent = [...events].reverse().find((e) => {
    const stage = String(e?.stage ?? "").toLowerCase();
    return stage === "return_cancelled" || stage === "return_cancellation";
  });
  const location = parseShopLocation(shop.location);

  return {
    id: String(row.id ?? ""),
    number: String(row.id ?? ""),
    reference: String(row.id ?? "").slice(0, 8),
    orderNo: String(row.order_id ?? ""),
    createdAt: row.created_at || null,
    statusKey,
    theme: returnThemeFor(statusKey),
    lines,
    payment: { subtotal, shipping, total: subtotal + shipping },
    delivery: {
      address: formatShippingAddress(row.shipping_address),
      method: String(row.shipping_method || "").split("_").join(" ") || "Awaiting shipment",
      eta: String(row.estimated_delivery_date || "").split("_").join(" ") || "Not available",
      tracking: String(row.tracking_number || "Not Available"),
    },
    showSummary: events.length > 1,
    cancelled: statusKey.includes("cancel"),
    cancelMessage: statusKey.includes("cancel") ? describeCancellation(events, "return") : "",
    cancelNote: String(cancelEvent?.notes ?? "").trim(),
    dispute: data.dispute && typeof data.dispute === "object" ? { id: String(data.dispute.id ?? "") } : null,
    orderId: Number(row.order_id) || null,
    shop: {
      name: String(shop.name ?? "Shop"),
      meta: [location.city, location.state, location.country].filter(Boolean).join(", ") || "Shop location unavailable",
    },
  };
}

// ============================================================================
// DISPUTE MAPPING
// ============================================================================

/** @param {unknown} statusRaw */
function isClosedStatus(statusRaw) {
  const s = String(statusRaw || "").toLowerCase();
  return (
    s.includes("resolved") ||
    s.includes("closed") ||
    s.includes("won") ||
    s.includes("lost") ||
    s.includes("denied") ||
    s.includes("dismissed") ||
    s.includes("refunded")
  );
}

/**
 * @param {string} value
 * @returns {string}
 */
export function shortReason(value) {
  const s = String(value || "").trim();
  if (!s) return "Dispute raised for this order";
  if (s.length <= 96) return s;
  return `${s.slice(0, 93)}...`;
}

/**
 * "First product +N more", as the app's dispute card titles it
 * @param {Record<string, any>[]} items - Dispute `order_items`
 * @returns {string}
 */
function disputeProductTitle(items) {
  const names = (Array.isArray(items) ? items : [])
    .map((line) => String(line?.name?.name ?? line?.name ?? "").trim())
    .filter(Boolean);
  if (!names.length) return "";
  return names.length > 1 ? `${names[0]} +${names.length - 1} more` : names[0];
}

/**
 * @param {Record<string, any>} row - `/buyer/disputes` row
 * @returns {object} Card model
 */
function mapApiRowToDispute(row) {
  const id = String(row.id ?? "").trim();
  const orderNo = String(row.order_id ?? row.order?.id ?? row.orderId ?? "").trim();
  const statusKey = String(row.status ?? row.state ?? row.dispute_status ?? "open")
    .trim()
    .toLowerCase();
  const reason =
    (typeof row.reason === "string" && row.reason.trim()) ||
    (typeof row.title === "string" && row.title.trim()) ||
    "Dispute raised for this order";
  return {
    id,
    ref: String(row.dispute_ref ?? id),
    orderNo,
    title: disputeProductTitle(row.order_items) || shortReason(reason),
    reason,
    thumb: DISPUTE_THUMB,
    statusKey,
    group: disputeGroup(statusKey),
    createdAt: row.created_at ?? row.createdAt ?? row.date ?? row.opened_at ?? null,
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

/**
 * Filter group for a dispute status
 * @param {string} statusKey
 * @returns {"open"|"escalated"|"resolved"}
 */
function disputeGroup(statusKey) {
  if (isClosedStatus(statusKey)) return "resolved";
  if (statusKey === "escalated" || statusKey === "under_review") return "escalated";
  return "open";
}

/**
 * @param {Record<string, any>} data - `/buyer/disputes/:id` dispute
 * @returns {object} Detail model for the dispute detail panel (mirrors the app's dispute screen)
 */
function mapApiRowToDisputeDetail(data) {
  const row = data.dispute && typeof data.dispute === "object" ? data.dispute : data;
  const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const lineNames = {};
  (Array.isArray(row.order_items) ? row.order_items : []).forEach((item) => {
    lineNames[String(item.item_id)] = String(item.name?.name ?? item.name ?? "").trim();
  });
  const selected = Array.isArray(meta.selected_items) ? meta.selected_items : [];
  const statusKey = String(row.status ?? "open").trim().toLowerCase();

  return {
    id: String(row.id ?? ""),
    ref: String(row.dispute_ref ?? row.id ?? ""),
    statusKey,
    reason: String(row.reason ?? "").trim() || "—",
    description: String(row.description ?? "").trim(),
    resolution: String(row.resolution ?? "").trim(),
    amountPaid: Number(row.order?.amount_paid) || 0,
    preferred: String(meta.preferred_resolution_label ?? "").trim() || "—",
    vendorName: [row.vendor?.fname, row.vendor?.lname].filter(Boolean).join(" ").trim() || "—",
    orderNo: String(row.orderNumberDisplay ?? row.order_id ?? row.order?.id ?? "—"),
    orderDate: row.order?.created_at ?? null,
    deliveryDate: row.order_event?.created_at ?? null,
    items: selected.map((item, i) => ({
      id: String(item.item_id ?? item.id ?? i),
      name: String(item.name ?? lineNames[String(item.item_id)] ?? "—"),
      qty: item.qty != null ? Number(item.qty) : null,
      unitPrice: item.unit_price != null ? Number(item.unit_price) : null,
      total: item.total_price != null ? Number(item.total_price) : null,
    })),
    evidence: (Array.isArray(meta.evidence) ? meta.evidence : [])
      .map((ev, i) => ({
        id: `${i}`,
        url: mediaUrl(ev?.url ?? ev?.uri),
        kind: ev?.kind === "video" ? "video" : "image",
        caption: String(ev?.caption ?? "").trim(),
      }))
      .filter((ev) => ev.url),
  };
}

// ============================================================================
// PRODUCT REVIEW MAPPING
// ============================================================================

/**
 * @param {unknown} raw - Media path or absolute URL
 * @returns {string}
 */
function mediaUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  return `https://cdn.deedyte.com/${value.replace(/^\//, "")}`;
}

/**
 * @param {Record<string, any>} row - `/buyer/product-pending-reviews` row
 * @returns {object} Card model
 */
function mapApiRowToPendingReview(row) {
  return {
    id: String(row.orderItemId),
    orderItemId: Number(row.orderItemId),
    orderId: Number(row.orderId),
    productId: Number(row.productId),
    productName: row.productName || "Product",
    thumb: mediaUrl(row.productImage) || ORDER_THUMB,
    shopName: row.shopName || "",
    quantity: Number(row.quantity) > 0 ? Number(row.quantity) : 1,
    totalPrice: Number(row.totalPrice),
    completedAt: row.completedAt || null,
  };
}

/**
 * Posts a product review for a purchased item
 * @param {object} item - Card model from {@link mapApiRowToPendingReview}
 * @param {{ rating: number, reviewTag: string, comment: string }} review
 * @returns {Promise<{ ok: boolean, message: string }>}
 */
export async function submitProductReview(item, { rating, reviewTag, comment }) {
  try {
    const res = await fetch(`${API_BACKEND}/buyer/product-review`, {
      method: "POST",
      credentials: "include",
      headers: buyerAuthHeaders(),
      body: JSON.stringify({
        order_item_id: item.orderItemId,
        order_id: item.orderId,
        product_id: item.productId,
        rating,
        review_tag: reviewTag,
        comment,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, message: "Thanks, your review was posted." };
    return {
      ok: false,
      message: typeof data.error === "string" && data.error ? data.error : "Could not post review.",
    };
  } catch {
    return { ok: false, message: "Could not post review." };
  }
}

// ============================================================================
// HOOKS
// ============================================================================

/**
 * Loads the signed-in customer's orders
 * @returns {{ loading: boolean, orders: object[] }}
 */
export function useBuyerOrders() {
  const [loading, setLoading] = useState(true);
  const [all, setAll] = useState([]);
  const sessionTick = useCustomerSessionTick();
  const liveTick = useActivityLiveTick("order");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BACKEND}/buyer/orders`, {
          method: "GET",
          credentials: "include",
          headers: buyerAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        const rows = res.ok && Array.isArray(data.orders) ? data.orders : [];
        setAll(rows.map(mapApiRowToOrder));
      } catch {
        if (!cancelled) setAll([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionTick, liveTick]);

  return useMemo(() => ({ loading, orders: all }), [all, loading]);
}

/**
 * Loads the signed-in customer's return requests
 * @returns {{ loading: boolean, returns: object[] }}
 */
export function useBuyerReturns() {
  const [loading, setLoading] = useState(true);
  const [returns, setReturns] = useState([]);
  const liveTick = useActivityLiveTick("return");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BACKEND}/buyer/returns`, {
          method: "GET",
          credentials: "include",
          headers: buyerAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        const rows = res.ok && Array.isArray(data.returns) ? data.returns : [];
        setReturns(rows.map(mapApiRowToReturn));
      } catch {
        if (!cancelled) setReturns([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [liveTick]);

  return { loading, returns };
}

/**
 * Loads the signed-in customer's disputes
 * @returns {{ loading: boolean, error: string, disputes: object[] }}
 */
export function useBuyerDisputes() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [disputes, setDisputes] = useState([]);
  const liveTick = useActivityLiveTick("dispute");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BACKEND}/buyer/disputes`, {
          method: "GET",
          credentials: "include",
          headers: buyerAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setDisputes([]);
          setError(
            typeof data.error === "string" && data.error ? data.error : "Could not load disputes.",
          );
          return;
        }
        const rows = Array.isArray(data.disputes) ? data.disputes : [];
        setDisputes(rows.map(mapApiRowToDispute).filter((d) => d.id));
      } catch {
        if (!cancelled) {
          setDisputes([]);
          setError("Could not load disputes.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [liveTick]);

  return { loading, error, disputes };
}

/**
 * Loads purchased items still waiting for a product review
 * @returns {{ loading: boolean, error: string, items: object[], removeItem: (id: string) => void }}
 */
export function useBuyerPendingReviews() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [items, setItems] = useState([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BACKEND}/buyer/product-pending-reviews`, {
          method: "GET",
          credentials: "include",
          headers: buyerAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !Array.isArray(data)) {
          setItems([]);
          setError(
            typeof data?.error === "string" && data.error ? data.error : "Could not load reviews.",
          );
          return;
        }
        setItems(data.map(mapApiRowToPendingReview));
      } catch {
        if (!cancelled) {
          setItems([]);
          setError("Could not load reviews.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const removeItem = (id) => setItems((list) => list.filter((item) => item.id !== id));

  return { loading, error, items, removeItem };
}

/**
 * Loads one record's detail for the detail panel / bottom sheet
 * @param {string} path - API path without the id, e.g. "/buyer/orders"
 * @param {string|null} id - Selected id (null = nothing selected)
 * @param {string} key - Property of the response holding the record
 * @param {(data: Record<string, any>) => object} mapper
 * @returns {{ loading: boolean, detail: object|null }}
 */
function useBuyerDetail(path, id, key, mapper) {
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState(null);
  const sessionTick = useCustomerSessionTick();
  const liveKind = path.endsWith("/returns") ? "return" : path.endsWith("/disputes") ? "dispute" : "order";
  const liveTick = useActivityLiveTick(liveKind);
  const loadedKey = useRef("");

  useEffect(() => {
    if (!id) {
      setDetail(null);
      setLoading(false);
      loadedKey.current = "";
      return undefined;
    }
    let cancelled = false;
    const requestKey = `${path}:${id}`;
    const silent = loadedKey.current === requestKey;
    if (!silent) {
      setLoading(true);
      setDetail(null);
    }
    (async () => {
      try {
        const res = await fetch(`${API_BACKEND}${path}/${encodeURIComponent(id)}`, {
          method: "GET",
          credentials: "include",
          headers: buyerAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        const next = res.ok && data[key] ? mapper(data[key]) : null;
        if (next) loadedKey.current = requestKey;
        setDetail(next);
      } catch {
        if (!cancelled) setDetail(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // `mapper` is a module-level function, so it never changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, id, key, sessionTick, liveTick]);

  return { loading, detail };
}

/**
 * @param {string|null} orderId
 * @returns {{ loading: boolean, detail: object|null }}
 */
export function useBuyerOrderDetail(orderId) {
  return useBuyerDetail("/buyer/orders", orderId, "order", mapApiRowToOrderDetail);
}

/**
 * @param {string|null} returnId
 * @returns {{ loading: boolean, detail: object|null }}
 */
export function useBuyerReturnDetail(returnId) {
  return useBuyerDetail("/buyer/returns", returnId, "return", mapApiRowToReturnDetail);
}

/**
 * @param {string|null} disputeId
 * @returns {{ loading: boolean, detail: object|null }}
 */
export function useBuyerDisputeDetail(disputeId) {
  return useBuyerDetail("/buyer/disputes", disputeId, "dispute", mapApiRowToDisputeDetail);
}
