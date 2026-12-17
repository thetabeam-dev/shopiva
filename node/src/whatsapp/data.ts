import { db } from "../config/database.js";
import { formatPhoneNumber } from "../utils/phone.js";
import type { OrderHit, ProductHit } from "./replies.js";

export async function claimInboundMessage(input: {
  id: string;
  from: string;
  type: string;
  body: string;
}): Promise<boolean> {
  const pool = await db();
  const { rows } = await pool.query(
    `INSERT INTO whatsapp_messages (wa_message_id, direction, wa_from, message_type, body, status)
     VALUES ($1, 'inbound', $2, $3, $4, 'received')
     ON CONFLICT (wa_message_id) DO NOTHING
     RETURNING id`,
    [input.id, input.from, input.type, input.body.slice(0, 500)],
  );
  return rows.length > 0;
}

export async function recordOutbound(input: {
  id: string;
  to: string;
  type: string;
  body: string;
}): Promise<void> {
  const pool = await db();
  await pool.query(
    `INSERT INTO whatsapp_messages (wa_message_id, direction, wa_from, message_type, body, status)
     VALUES ($1, 'outbound', $2, $3, $4, 'sent')
     ON CONFLICT (wa_message_id) DO NOTHING`,
    [input.id, input.to, input.type, input.body.slice(0, 500)],
  );
}

export async function recordStatus(input: {
  id: string;
  status: string;
  recipient?: string;
  error?: string;
}): Promise<void> {
  const pool = await db();
  const updated = await pool.query(
    `UPDATE whatsapp_messages
     SET status = $2, error = $3, updated_at = NOW()
     WHERE wa_message_id = $1`,
    [input.id, input.status, input.error ?? null],
  );
  if ((updated.rowCount ?? 0) > 0) return;
  await pool.query(
    `INSERT INTO whatsapp_messages (wa_message_id, direction, wa_from, message_type, status, error)
     VALUES ($1, 'status', $2, 'status', $3, $4)
     ON CONFLICT (wa_message_id) DO UPDATE
     SET status = EXCLUDED.status, error = EXCLUDED.error, updated_at = NOW()`,
    [input.id, input.recipient ?? null, input.status, input.error ?? null],
  );
}

export async function searchProducts(query: string): Promise<ProductHit[]> {
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    name: string;
    price: string | null;
    currency: string | null;
    quantity: string | null;
    thumbnail_url: string | null;
  }>(
    `SELECT p.id, p.name, p.thumbnail_url,
            MIN(i.price) AS price,
            COALESCE(MAX(i.currency), 'NGN') AS currency,
            COALESCE(SUM(i.quantity), 0) AS quantity
     FROM products p
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE p.is_published = true
       AND p.status = 'active'
       AND (
         p.name ILIKE $1
         OR p.category ILIKE $1
         OR COALESCE(p.brand, '') ILIKE $1
       )
     GROUP BY p.id
     ORDER BY p.is_featured DESC, p.published_at DESC NULLS LAST
     LIMIT 5`,
    [`%${query.replace(/[%_]/g, "")}%`],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    price: row.price == null ? null : Number(row.price),
    currency: row.currency || "NGN",
    quantity: Number(row.quantity ?? 0),
    thumbnail_url: row.thumbnail_url,
    path: `/${row.id}`,
  }));
}

export async function findProduct(id: string): Promise<ProductHit | null> {
  const productId = Number(id);
  if (!Number.isInteger(productId) || productId <= 0) return null;
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    name: string;
    price: string | null;
    currency: string | null;
    quantity: string | null;
    thumbnail_url: string | null;
  }>(
    `SELECT p.id, p.name, p.thumbnail_url,
            MIN(i.price) AS price,
            COALESCE(MAX(i.currency), 'NGN') AS currency,
            COALESCE(SUM(i.quantity), 0) AS quantity
     FROM products p
     LEFT JOIN inventory i ON i.product_id = p.id
     WHERE p.id = $1 AND p.is_published = true AND p.status = 'active'
     GROUP BY p.id`,
    [productId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    name: row.name,
    price: row.price == null ? null : Number(row.price),
    currency: row.currency || "NGN",
    quantity: Number(row.quantity ?? 0),
    thumbnail_url: row.thumbnail_url,
    path: `/${row.id}`,
  };
}

export type LinkedCustomer = { id: string } | { reason: "missing" | "ambiguous" };

export async function linkCustomer(whatsappFrom: string): Promise<LinkedCustomer> {
  const subscriber = formatPhoneNumber(whatsappFrom);
  if (!subscriber) return { reason: "missing" };
  const pool = await db();
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id::text AS id
     FROM users
     WHERE CASE
       WHEN LEFT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 3) = '234'
         THEN SUBSTRING(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g') FROM 4)
       ELSE LTRIM(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), '0')
     END = $1
     LIMIT 2`,
    [subscriber],
  );
  if (rows.length === 0) return { reason: "missing" };
  if (rows.length > 1) return { reason: "ambiguous" };
  const id = rows[0]?.id;
  if (!id) return { reason: "missing" };
  return { id };
}

function deliveryDate(value: string | null): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const day = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return day?.[1] ?? null;
}

export async function listCustomerOrders(customerId: string, orderId?: string): Promise<OrderHit[]> {
  const pool = await db();
  const params: Array<string> = [customerId];
  let orderFilter = "";
  if (orderId && /^\d+$/.test(orderId)) {
    params.push(orderId);
    orderFilter = ` AND id = $2`;
  }
  const { rows } = await pool.query<{
    id: number;
    fulfillment_status: string;
    payment_status: string;
    shipping_method: string | null;
    tracking_number: string | null;
    estimated_delivery_date: string | null;
    total_paid: string;
    currency: string;
  }>(
    `SELECT id, fulfillment_status, payment_status, shipping_method, tracking_number,
            estimated_delivery_date::text AS estimated_delivery_date,
            total_paid, currency
     FROM orders
     WHERE customer_id = $1${orderFilter}
     ORDER BY created_at DESC
     LIMIT 5`,
    params,
  );
  return rows.map((row) => ({
    id: Number(row.id),
    fulfillmentStatus: row.fulfillment_status,
    paymentStatus: row.payment_status,
    shippingMethod: row.shipping_method,
    trackingNumber: row.tracking_number,
    estimatedDelivery: deliveryDate(row.estimated_delivery_date),
    total: Number(row.total_paid),
    currency: row.currency || "NGN",
  }));
}

export async function optOutMarketing(whatsappFrom: string): Promise<void> {
  const subscriber = formatPhoneNumber(whatsappFrom);
  if (!subscriber) return;
  const pool = await db();
  await pool.query(
    `UPDATE users
     SET notificationpreferences = jsonb_set(
           jsonb_set(
             COALESCE(notificationpreferences, '{}'::jsonb),
             '{whatsapp,marketing}',
             'false'::jsonb,
             true
           ),
           '{whatsapp,marketingOptOutAt}',
           to_jsonb(NOW()),
           true
         )
     WHERE CASE
       WHEN LEFT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 3) = '234'
         THEN SUBSTRING(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g') FROM 4)
       ELSE LTRIM(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), '0')
     END = $1`,
    [subscriber],
  );
}
