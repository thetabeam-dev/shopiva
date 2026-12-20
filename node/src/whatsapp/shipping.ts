import { db } from "../config/database.js";
import { createAndEmitNotification } from "../services/notifications.js";
import { sendWhatsAppMessage } from "./client.js";
import { vendorShippingFeeFlow } from "./replies.js";
import { formatPhoneNumber } from "../utils/phone.js";

export type DeliveryChoice = "pickup" | "ship";

export type ProductShop = {
  shopId: string;
  vendorId: string;
  location: string;
};

export type ShippingRequest = {
  sessionId: string;
  productId: string;
  phone: string;
  shopId: string;
  vendorId: string;
  productPrice: number | null;
  currency: string;
  recipientName: string;
  address: string;
  addressLine2: string;
  addressLine3: string;
  city: string;
  state: string;
  instructions: string;
  productName?: string;
  productImage?: string;
  quantityLabel?: string;
  variantId?: string;
  inventoryId?: string;
  variantLabel?: string;
  shippingFee: number | null;
  status: "awaiting_fee" | "fee_set";
};

const requests = new Map<string, ShippingRequest>();
const claimedCheckouts = new Set<string>();

export function claimCheckoutToken(token: string): boolean {
  if (!token || claimedCheckouts.has(token)) return false;
  claimedCheckouts.add(token);
  return true;
}

export function deliveryChoice(values: Record<string, unknown>): DeliveryChoice | null {
  const raw = ["delivery_method", "delivery_option", "shipping_method", "fulfillment"]
    .map((key) => values[key])
    .find((value) => typeof value === "string");
  const text = String(raw ?? "").trim().toLowerCase().replace(/[_-]+/g, " ");
  if (!text) return null;
  if (/\bpick\s?up\b|\bpickup\b|shop location|vendor/.test(text)) return "pickup";
  if (/ship|my location|deliver/.test(text)) return "ship";
  return null;
}

export function openShippingRequest(request: Omit<ShippingRequest, "shippingFee" | "status">): ShippingRequest {
  const saved: ShippingRequest = { ...request, shippingFee: null, status: "awaiting_fee" };
  requests.set(request.sessionId, saved);
  return saved;
}

export function readShippingRequest(sessionId: string): ShippingRequest | null {
  return requests.get(sessionId) ?? null;
}

export async function loadProductShop(productId: string): Promise<ProductShop | null> {
  const id = Number(productId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    ownerid: number | null;
    name: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
  }>(
    `SELECT s.id, s.ownerid, s.name,
            s.location->>'address' AS address,
            s.location->>'city' AS city,
            s.location->>'state' AS state
     FROM products p
     INNER JOIN shops s ON s.id = p.shop_id
     WHERE p.id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row?.ownerid) return null;
  const location = [row.name, row.address, row.city, row.state].map((part) => part?.trim()).filter(Boolean).join(", ");
  return { shopId: String(row.id), vendorId: String(row.ownerid), location: location || "the vendor's shop" };
}

export async function vendorWhatsAppPhone(vendorId: string): Promise<string | null> {
  const id = Number(vendorId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const pool = await db();
  const { rows } = await pool.query<{ phone: string | null }>(
    `SELECT phone FROM users WHERE id = $1`,
    [id],
  );
  const subscriber = formatPhoneNumber(rows[0]?.phone);
  return subscriber ? `234${subscriber}` : null;
}

async function flowProductImage(url: string): Promise<string> {
  if (!url.startsWith("https://")) return "";
  try {
    const response = await fetch(url);
    if (!response.ok) return "";
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > 200_000) return url;
    return bytes.toString("base64");
  } catch {
    return url;
  }
}

export async function notifyVendorOfShipping(request: ShippingRequest): Promise<void> {
  const vendorId = Number(request.vendorId);
  const productId = Number(request.productId);
  if (!Number.isInteger(vendorId) || vendorId <= 0 || !Number.isInteger(productId)) return;
  await createAndEmitNotification({
    recipientId: vendorId,
    title: "Set a shipping fee",
    message: `A buyer requested delivery to ${request.city}, ${request.state}. Set the shipping fee for product ${request.productId}.`,
    sourceType: "order",
    sourceId: productId,
    role: "vendor",
  });
  const phone = await vendorWhatsAppPhone(request.vendorId);
  if (!phone) {
    console.error(JSON.stringify({ event: "whatsapp.vendor_phone_missing", vendorId: request.vendorId }));
    return;
  }
  await sendWhatsAppMessage(phone, vendorShippingFeeFlow({
    sessionId: request.sessionId,
    productId: request.productId,
    productName: request.productName || "Product",
    productImage: await flowProductImage(request.productImage || ""),
    quantity: request.quantityLabel || "1",
    unitPrice: request.productPrice == null ? "0" : String(request.productPrice),
    address: request.address,
    addressLine2: request.addressLine2,
    addressLine3: request.addressLine3,
    city: request.city,
    state: request.state,
  }));
}

export function confirmShippingFee(
  sessionId: string,
  vendorId: string,
  fee: number,
): { ok: true; request: ShippingRequest; total: number | null } | { ok: false; reason: string } {
  const request = requests.get(sessionId);
  if (!request) return { ok: false, reason: "This shipping request was not found." };
  if (request.vendorId !== vendorId) return { ok: false, reason: "This request belongs to another shop." };
  if (request.status === "fee_set") return { ok: false, reason: "The shipping fee is already set." };
  if (!Number.isFinite(fee) || fee < 0) return { ok: false, reason: "Enter a shipping fee of zero or more." };
  request.shippingFee = fee;
  request.status = "fee_set";
  const quantity = Math.max(1, Math.trunc(Number(request.quantityLabel) || 1));
  const total = request.productPrice == null ? null : request.productPrice * quantity + fee;
  return { ok: true, request, total };
}
