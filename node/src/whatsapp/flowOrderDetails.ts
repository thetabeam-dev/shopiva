import { db } from "../config/database.js";
import { isPickupShippingAddress } from "../utils/shippingAddress.js";
import { orderSmartLink } from "./orderLink.js";
import { authenticatedWhatsAppUrlForUser } from "../services/whatsappMagicLink.js";

const FALLBACK_IMAGE = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const LIST_IMAGE_BYTES = 100_000;

export type FlowOrderProduct = {
  id: string;
  title: string;
  description: string;
  image: string;
  "alt-text": string;
};

export type FlowOrderDetails = {
  order_reference: string;
  payment_status: string;
  order_date: string;
  fulfillment_heading: string;
  fulfillment_place: string;
  fulfillment_method: string;
  fulfillment_window_label: string;
  fulfillment_window: string;
  show_fulfillment_window: boolean;
  escrow_status: string;
  escrow_explanation: string;
  escrow_held: string;
  escrow_released: string;
  escrow_refunded: string;
  show_escrow: boolean;
  show_escrow_held: boolean;
  show_escrow_released: boolean;
  show_escrow_refunded: boolean;
  products: FlowOrderProduct[];
  products_message: string;
  payment_subtotal: string;
  payment_escrow_fee: string;
  payment_shipping: string;
  payment_discount: string;
  show_discount: boolean;
  payment_total: string;
  shop_name: string;
  shop_location: string;
  show_shop_location: boolean;
  full_order_url: string;
};

const PAYMENT_LABELS: Record<string, string> = {
  paid: "Paid",
  success: "Paid",
  unpaid: "Unpaid",
  refunded: "Refunded",
  cancelled: "Cancelled",
  canceled: "Cancelled",
};

const ESCROW_COPY: Record<string, { label: string; caption: string }> = {
  held: { label: "Held", caption: "Funds are held in escrow until delivery is completed or the order is otherwise resolved." },
  locked: { label: "Locked", caption: "Escrow has been locked due to dispute." },
  released: { label: "Released", caption: "Escrow has been released to the seller." },
  refunded: { label: "Refunded", caption: "Funds have been refunded from escrow to the buyer." },
  partially_released: { label: "Partially Released", caption: "Part of the escrow has been released to the seller." },
  partially_refunded: { label: "Partially Refunded", caption: "Part of the escrow has been refunded to the buyer." },
  disputed: { label: "Disputed", caption: "Escrow is on hold while this order is disputed." },
};

const DELIVERY_WINDOWS: Record<string, string> = {
  "24_hrs": "Within 24 hours (today)",
  "48_hrs": "Within 48 hours (tomorrow)",
  "72_hrs": "Within 72 hours (3 days)",
  "96_hrs": "Within 96 hours (4 days)",
  "120_hrs": "Within 120 hours (5 days)",
  "144_hrs": "Within 144 hours (6 days)",
  "168_hrs": "Within 168 hours (7 days)",
};

function clip(value: string, max: number): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return "Not available";
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function money(currency: string, amount: number): string {
  const formatted = (Number.isFinite(amount) ? amount : 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${currency || "NGN"} ${formatted}`;
}

function day(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? "Date unavailable";
}

function capitalizeWords(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function parseAddress(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  const text = String(raw ?? "").trim();
  if (!text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function formatShippingAddress(raw: unknown): string {
  const parsed = parseAddress(raw);
  if (!parsed) {
    const text = String(raw ?? "").trim();
    return text ? capitalizeWords(text) : "Not available";
  }
  const parts = [
    parsed.street_address ?? parsed.street,
    parsed.area_1 ?? parsed.area1,
    parsed.area_2 ?? parsed.area2,
    parsed.city,
    parsed.state,
    parsed.zipcode ?? parsed.zip_code ?? parsed.zip,
  ]
    .map((part) => capitalizeWords(String(part ?? "")))
    .filter(Boolean);
  return parts.join(", ") || String(parsed.label ?? "").trim() || "Not available";
}

function shopLocationLabel(location: unknown): string {
  let value = location;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      return trimmed;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const row = value as Record<string, unknown>;
  const city = typeof row.city === "string" ? row.city.trim() : "";
  const state = typeof row.state === "string" ? row.state.trim() : "";
  const address = typeof row.address === "string" ? row.address.trim() : "";
  return [city, state].filter(Boolean).join(", ") || address;
}

function paymentLabel(status: string | null): string {
  const key = String(status ?? "").trim().toLowerCase();
  return PAYMENT_LABELS[key] || (key ? capitalizeWords(key.replace(/_/g, " ")) : "Not available");
}

function deliveryWindow(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (DELIVERY_WINDOWS[raw]) return DELIVERY_WINDOWS[raw]!;
  const dayMatch = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (dayMatch?.[1]) return dayMatch[1];
  return raw.split("_").join(" ");
}

function isPickupOrder(order: {
  shipping_address: unknown;
  shipping_method: string | null;
}): boolean {
  if (isPickupShippingAddress(order.shipping_address)) return true;
  return String(order.shipping_method ?? "").trim() === "customer_pickup";
}

async function listImage(url: string | null): Promise<string> {
  const { flowProductImageBase64 } = await import("./flowEndpoint.js");
  const encoded = await flowProductImageBase64(url);
  const bytes = Math.floor((encoded.length * 3) / 4);
  return bytes > 0 && bytes <= LIST_IMAGE_BYTES ? encoded : FALLBACK_IMAGE;
}

export async function orderDetailsForCustomer(customerId: string, orderId: string): Promise<FlowOrderDetails | null> {
  if (!/^\d+$/.test(orderId) || orderId === "0") return null;
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    shop_id: string;
    amount_paid: string | null;
    shipping_fee: string | null;
    shipping_subsidy: string | null;
    discount_amount: string | null;
    promo_name: string | null;
    total_paid: string | null;
    currency: string | null;
    fulfillment_status: string | null;
    escrow_status: string | null;
    payment_status: string | null;
    shipping_address: unknown;
    shipping_method: string | null;
    estimated_delivery_date: string | null;
    created_at: string | null;
  }>(
    `SELECT id, shop_id::text AS shop_id, amount_paid::text AS amount_paid, shipping_fee::text AS shipping_fee,
            COALESCE(shipping_subsidy, 0)::text AS shipping_subsidy, COALESCE(discount_amount, 0)::text AS discount_amount,
            promo_name, total_paid::text AS total_paid, currency, fulfillment_status, escrow_status, payment_status,
            shipping_address, shipping_method, estimated_delivery_date::text AS estimated_delivery_date,
            created_at::text AS created_at
     FROM orders
     WHERE id = $1 AND customer_id = $2
     LIMIT 1`,
    [orderId, customerId],
  );
  const order = rows[0];
  if (!order) return null;

  const currency = order.currency || "NGN";
  const pickup = isPickupOrder(order);
  const { rows: shopRows } = await pool.query<{ name: string | null; location: unknown }>(
    `SELECT name, location FROM shops WHERE id = $1 LIMIT 1`,
    [order.shop_id],
  );
  const shop = shopRows[0];
  const shopName = shop?.name?.trim() || "Shop";
  const shopLocation = shopLocationLabel(shop?.location);
  const pickupPlace = [shopName, shopLocation].filter(Boolean).join(" · ") || formatShippingAddress(order.shipping_address);

  let escrowHeld = 0;
  let escrowReleased = 0;
  let escrowRefunded = 0;
  let escrowFee = 0;
  let escrowStatus = String(order.escrow_status ?? "").trim().toLowerCase();
  try {
    const { rows: escrowRows } = await pool.query<{
      status: string | null;
      amount_held_kobo: string | number | null;
      amount_released_kobo: string | number | null;
      amount_refunded_kobo: string | number | null;
      fee_kobo: string | number | null;
    }>(
      `SELECT status, amount_held_kobo, amount_released_kobo, amount_refunded_kobo
       FROM escrow_transactions
       WHERE order_id = $1
       LIMIT 1`,
      [order.id],
    );
    const escrow = escrowRows[0];
    if (escrow) {
      escrowStatus = String(escrow.status ?? escrowStatus).trim().toLowerCase() || escrowStatus;
      escrowHeld = Number(escrow.amount_held_kobo || 0) / 100;
      escrowReleased = Number(escrow.amount_released_kobo || 0) / 100;
      escrowRefunded = Number(escrow.amount_refunded_kobo || 0) / 100;
    }
  } catch {
    escrowHeld = 0;
  }
  try {
    const { rows: feeRows } = await pool.query<{ fee_kobo: string | number | null }>(
      `SELECT fee_kobo FROM escrow_transactions WHERE order_id = $1 LIMIT 1`,
      [order.id],
    );
    escrowFee = Number(feeRows[0]?.fee_kobo ?? 0) / 100;
  } catch {
    escrowFee = 0;
  }

  const { rows: items } = await pool.query<{
    id: number;
    units: number | null;
    unit_price: string | null;
    total_price: string | null;
    name: string | null;
    thumbnail_url: string | null;
  }>(
    `SELECT i.id, i.units, i.unit_price::text AS unit_price, i.total_price::text AS total_price,
            p.name, p.thumbnail_url
     FROM order_items i
     LEFT JOIN products p ON p.id::text = i.item_id
     WHERE i.order_id = $1
     ORDER BY i.id
     LIMIT 20`,
    [order.id],
  );

  const products: FlowOrderProduct[] = [];
  for (const item of items) {
    const qty = Number(item.units || 1) || 1;
    const unit = Number(item.unit_price || 0);
    const total = Number(item.total_price || unit * qty);
    const name = item.name?.trim() || "Order item";
    products.push({
      id: String(item.id),
      title: clip(name, 30),
      description: clip(`Qty ${qty} · ${money(currency, unit)} · ${money(currency, total)}`, 300),
      image: await listImage(item.thumbnail_url),
      "alt-text": clip(name, 100),
    });
  }
  if (products.length === 0) {
    products.push({
      id: "0",
      title: "No products listed",
      description: "This order has no product rows.",
      image: FALLBACK_IMAGE,
      "alt-text": "No products listed",
    });
  }

  const discount = Math.max(0, Number(order.discount_amount || 0));
  const shipping = Number(order.shipping_fee || 0);
  const subsidy = Math.max(0, Number(order.shipping_subsidy || 0));
  const shippingLabel = subsidy > 0
    ? `${money(currency, Math.max(0, shipping - subsidy))} (subsidy ${money(currency, subsidy)})`
    : money(currency, shipping);
  const window = deliveryWindow(order.estimated_delivery_date);
  const escrowCopy = ESCROW_COPY[escrowStatus] || {
    label: escrowStatus ? capitalizeWords(escrowStatus.replace(/_/g, " ")) : "Not available",
    caption: "Escrow status for this order.",
  };
  const showEscrow = Boolean(escrowStatus);
  const showHeld = showEscrow && escrowHeld > 0 && ["held", "locked", "disputed", "partially_released", "partially_refunded"].includes(escrowStatus);
  const showReleased = showEscrow && escrowReleased > 0;
  const showRefunded = showEscrow && escrowRefunded > 0;

  return {
    order_reference: `Order #${order.id}`,
    payment_status: `Payment: ${paymentLabel(order.payment_status)}`,
    order_date: `Order date: ${day(order.created_at)}`,
    fulfillment_heading: pickup ? "Pickup Location" : "Delivery Address",
    fulfillment_place: clip(pickup ? pickupPlace : formatShippingAddress(order.shipping_address), 300),
    fulfillment_method: pickup ? "Fulfillment: Customer Pickup" : "Fulfillment: Delivery",
    fulfillment_window_label: pickup ? "Ready window" : "Estimated Delivery",
    fulfillment_window: window || "Not available",
    show_fulfillment_window: Boolean(window),
    escrow_status: `Status: ${escrowCopy.label}`,
    escrow_explanation: escrowCopy.caption,
    escrow_held: `Amount held: ${money(currency, escrowHeld)}`,
    escrow_released: `Amount released: ${money(currency, escrowReleased)}`,
    escrow_refunded: `Amount refunded: ${money(currency, escrowRefunded)}`,
    show_escrow: showEscrow,
    show_escrow_held: showHeld,
    show_escrow_released: showReleased,
    show_escrow_refunded: showRefunded,
    products,
    products_message: products[0]?.id === "0" ? "No products are listed on this order." : "Products on this order.",
    payment_subtotal: `Subtotal: ${money(currency, Number(order.amount_paid || 0))}`,
    payment_escrow_fee: `Escrow fee: ${money(currency, escrowFee)}`,
    payment_shipping: `Shipping cost: ${shippingLabel}`,
    payment_discount: discount > 0
      ? `Discount: -${money(currency, discount)}${order.promo_name?.trim() ? ` (${order.promo_name.trim()})` : ""}`
      : `Discount: ${money(currency, 0)}`,
    show_discount: discount > 0,
    payment_total: `Total paid: ${money(currency, Number(order.total_paid || 0))}`,
    shop_name: shopName,
    shop_location: shopLocation || "Not available",
    show_shop_location: Boolean(shopLocation),
    full_order_url: await authenticatedWhatsAppUrlForUser(Number(customerId), orderSmartLink(String(order.id))),
  };
}
