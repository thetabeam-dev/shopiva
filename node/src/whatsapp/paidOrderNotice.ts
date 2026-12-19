import { db } from "../config/database.js";
import { authenticatedWhatsAppUrlForUser } from "../services/whatsappMagicLink.js";
import { formatPhoneNumber } from "../utils/phone.js";
import { isPickupShippingAddress } from "../utils/shippingAddress.js";
import { sendWhatsAppMessage, type OutboundMessage } from "./client.js";
import { missingMessagingSettings } from "./config.js";
import { orderAppLink, orderSmartLink } from "./orderLink.js";

export type PaidOrderNoticeDetails = {
  orderId: number;
  buyerName: string;
  buyerPhone: string;
  shopName: string;
  shopLocation: string;
  shopPhone: string;
  deliveryMethod: "Pickup" | "Shipping";
  shippingAddress: string;
  amountPaid: number;
  currency: string;
  paidAt: string;
  thumbnailUrl: string;
};

type NoticeRole = "buyer" | "vendor";

function clean(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function displayName(fname: unknown, lname: unknown, fallback: string): string {
  const name = [clean(fname), clean(lname)].filter(Boolean).join(" ");
  return name || fallback;
}

export function displayWhatsAppNumber(value: unknown): string {
  const subscriber = formatPhoneNumber(value);
  if (subscriber && subscriber.length === 10 && /^[789]/.test(subscriber)) {
    return `+234${subscriber}`;
  }
  const raw = clean(value);
  return raw || "Not available";
}

export function whatsappSendAddress(value: unknown): string | null {
  const subscriber = formatPhoneNumber(value);
  if (!subscriber || subscriber.length !== 10 || !/^[789]/.test(subscriber)) return null;
  return `234${subscriber}`;
}

function parseAddress(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  const text = String(raw ?? "").trim();
  if (!text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

export function formatPaidOrderAddress(raw: unknown): string {
  const parsed = parseAddress(raw);
  if (!parsed) {
    const text = clean(raw);
    return text || "Not available";
  }
  const parts = [
    parsed.street_address ?? parsed.street,
    parsed.area_1 ?? parsed.area1,
    parsed.area_2 ?? parsed.area2,
    parsed.city,
    parsed.state,
    parsed.zipcode ?? parsed.zip_code ?? parsed.zip,
  ]
    .map((part) => clean(part))
    .filter(Boolean);
  return parts.join(", ") || clean(parsed.label) || "Not available";
}

export function shopLocationLabel(location: unknown): string {
  let value = location;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "Not available";
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      return trimmed;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Not available";
  const row = value as Record<string, unknown>;
  const city = clean(row.city);
  const state = clean(row.state);
  const address = clean(row.address);
  return [city, state].filter(Boolean).join(", ") || address || "Not available";
}

export function isPaidOrderPickup(shippingAddress: unknown, shippingMethod: unknown): boolean {
  if (isPickupShippingAddress(shippingAddress)) return true;
  const method = clean(shippingMethod).toLowerCase().replace(/[_-]+/g, " ");
  return method === "customer pickup" || method === "pickup";
}

export function formatPaidAt(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  if (Number.isNaN(date.getTime())) return "Not available";
  return date.toLocaleString("en-NG", {
    timeZone: "Africa/Lagos",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatPaidAmount(amount: number, currency = "NGN"): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const formatted = value.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === "NGN" ? `₦${formatted}` : `${currency} ${formatted}`;
}

function detailLines(details: PaidOrderNoticeDetails, role: NoticeRole): string[] {
  const lines = role === "vendor"
    ? [
        "An order was paid for. Here are the details.",
        `user: ${details.buyerName}`,
        `phone: ${details.buyerPhone}`,
      ]
    : [
        "You paid for an order. Here are the details.",
        `shop name: ${details.shopName}`,
        `shop location: ${details.shopLocation}`,
        `phone: ${details.shopPhone}`,
      ];
  lines.push(`delivery-method: ${details.deliveryMethod}`);
  if (details.deliveryMethod === "Shipping") {
    lines.push(`shipping address: ${details.shippingAddress}`);
  }
  lines.push(`amount paid: ${formatPaidAmount(details.amountPaid, details.currency)}`);
  lines.push(`payment made at: ${details.paidAt}`);
  return lines;
}

export function paidOrderNoticeBody(details: PaidOrderNoticeDetails, role: NoticeRole): string {
  return detailLines(details, role).join("\n");
}

export function paidOrderNoticeMessage(
  details: PaidOrderNoticeDetails,
  role: NoticeRole,
  viewUrl: string,
): OutboundMessage {
  const imageUrl = details.thumbnailUrl.startsWith("https://") ? details.thumbnailUrl : "";
  return {
    kind: "cta",
    body: paidOrderNoticeBody(details, role),
    url: viewUrl,
    title: "View order",
    ...(imageUrl ? { imageUrl } : {}),
  };
}

async function claimNotice(orderId: number, role: NoticeRole): Promise<boolean> {
  const pool = await db();
  const { rows } = await pool.query<{ order_id: number }>(
    `INSERT INTO whatsapp_paid_order_notices (order_id, recipient_role)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING
     RETURNING order_id`,
    [orderId, role],
  );
  return Boolean(rows[0]);
}

async function releaseNotice(orderId: number, role: NoticeRole): Promise<void> {
  const pool = await db();
  await pool.query(
    `DELETE FROM whatsapp_paid_order_notices WHERE order_id = $1 AND recipient_role = $2`,
    [orderId, role],
  );
}

async function loadPaidOrderNotice(orderId: number): Promise<{
  details: PaidOrderNoticeDetails;
  buyerId: number;
  vendorId: number;
  buyerSendTo: string | null;
  vendorSendTo: string | null;
} | null> {
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    customer_id: string;
    shop_id: string;
    total_paid: string | number | null;
    currency: string | null;
    shipping_address: unknown;
    shipping_method: string | null;
    payment_status: string | null;
    created_at: Date | string | null;
    updated_at: Date | string | null;
    buyer_fname: string | null;
    buyer_lname: string | null;
    buyer_phone: string | null;
    buyer_wa_phone: string | null;
    vendor_id: number | null;
    vendor_phone: string | null;
    shop_name: string | null;
    shop_phone: string | null;
    shop_location: unknown;
    thumbnail_url: string | null;
  }>(
    `SELECT o.id,
            o.customer_id::text AS customer_id,
            o.shop_id::text AS shop_id,
            o.total_paid,
            o.currency,
            o.shipping_address,
            o.shipping_method,
            o.payment_status,
            o.created_at,
            o.updated_at,
            buyer.fname AS buyer_fname,
            buyer.lname AS buyer_lname,
            buyer.phone AS buyer_phone,
            COALESCE(identity.phone_e164, identity.phone_subscriber) AS buyer_wa_phone,
            shop.ownerid AS vendor_id,
            vendor.phone AS vendor_phone,
            shop.name AS shop_name,
            shop.contactphone AS shop_phone,
            shop.location AS shop_location,
            (
              SELECT p.thumbnail_url
              FROM order_items oi
              JOIN products p ON p.id::text = oi.item_id
              WHERE oi.order_id = o.id
              ORDER BY oi.id
              LIMIT 1
            ) AS thumbnail_url
     FROM orders o
     LEFT JOIN users buyer ON buyer.id::text = o.customer_id
     LEFT JOIN whatsapp_customer_identities identity ON identity.user_id = buyer.id
     LEFT JOIN shops shop ON shop.id::text = o.shop_id
     LEFT JOIN users vendor ON vendor.id = shop.ownerid
     WHERE o.id = $1
     LIMIT 1`,
    [orderId],
  );
  const row = rows[0];
  if (!row) return null;
  const payment = clean(row.payment_status).toLowerCase();
  if (payment && payment !== "success" && payment !== "paid") return null;

  const pickup = isPaidOrderPickup(row.shipping_address, row.shipping_method);
  const buyerPhoneSource = row.buyer_wa_phone || row.buyer_phone;
  const shopPhoneSource = row.vendor_phone || row.shop_phone;
  const paidAt = row.updated_at || row.created_at;
  return {
    buyerId: Number(row.customer_id),
    vendorId: Number(row.vendor_id),
    buyerSendTo: whatsappSendAddress(buyerPhoneSource),
    vendorSendTo: whatsappSendAddress(shopPhoneSource),
    details: {
      orderId: row.id,
      buyerName: displayName(row.buyer_fname, row.buyer_lname, "Customer"),
      buyerPhone: displayWhatsAppNumber(buyerPhoneSource),
      shopName: clean(row.shop_name) || "Shop",
      shopLocation: shopLocationLabel(row.shop_location),
      shopPhone: displayWhatsAppNumber(shopPhoneSource),
      deliveryMethod: pickup ? "Pickup" : "Shipping",
      shippingAddress: formatPaidOrderAddress(row.shipping_address),
      amountPaid: Number(row.total_paid || 0),
      currency: clean(row.currency) || "NGN",
      paidAt: formatPaidAt(paidAt),
      thumbnailUrl: clean(row.thumbnail_url),
    },
  };
}

async function sendRoleNotice(
  orderId: number,
  role: NoticeRole,
  to: string | null,
  userId: number,
  details: PaidOrderNoticeDetails,
  viewUrl: string,
): Promise<void> {
  if (!to || !Number.isFinite(userId) || userId <= 0) {
    console.error(JSON.stringify({
      event: "whatsapp.paid_order_notice_skipped",
      orderId,
      role,
      reason: to ? "missing_user" : "missing_phone",
    }));
    return;
  }
  if (!(await claimNotice(orderId, role))) return;
  try {
    const url = role === "buyer"
      ? await authenticatedWhatsAppUrlForUser(userId, viewUrl)
      : viewUrl;
    await sendWhatsAppMessage(to, paidOrderNoticeMessage(details, role, url));
  } catch (error) {
    await releaseNotice(orderId, role).catch(() => undefined);
    console.error(JSON.stringify({
      event: "whatsapp.paid_order_notice_failed",
      orderId,
      role,
      error: error instanceof Error ? error.message : "send failed",
    }));
  }
}

/** WhatsApp the buyer and vendor after an order is paid. Safe to call more than once. */
export async function notifyPaidOrderOnWhatsApp(orderId: unknown): Promise<void> {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) return;
  if (missingMessagingSettings().length > 0) return;
  try {
    const loaded = await loadPaidOrderNotice(id);
    if (!loaded) return;
    const buyerView = orderSmartLink(String(id));
    const vendorView = orderAppLink(String(id), "vendor");
    await sendRoleNotice(id, "buyer", loaded.buyerSendTo, loaded.buyerId, loaded.details, buyerView);
    await sendRoleNotice(id, "vendor", loaded.vendorSendTo, loaded.vendorId, loaded.details, vendorView);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.paid_order_notice_failed",
      orderId: id,
      error: error instanceof Error ? error.message : "notice failed",
    }));
  }
}
