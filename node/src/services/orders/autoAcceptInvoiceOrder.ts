import { db } from "../../config/database.js";
import { OrderHandler } from "../webhook/paystack.js";

/**
 * Chat-invoice checkouts are already priced (pickup or ship-to-address fee).
 * After the customer pays, skip vendor accept/reject and move to order_accepted.
 */
export async function autoAcceptInvoicePaidOrder(options: {
  orderId: string | number;
  customerId: string | number;
  shippingFeeFixed: boolean;
}): Promise<boolean> {
  if (!options.shippingFeeFixed) return false;
  const orderId = Number(options.orderId);
  if (!Number.isFinite(orderId) || orderId <= 0) return false;

  const pool = await db();
  const { rows } = await pool.query<{ fulfillment_status: string | null }>(
    `SELECT fulfillment_status FROM orders WHERE id = $1 LIMIT 1`,
    [orderId],
  );
  const status = String(rows[0]?.fulfillment_status ?? "").trim().toLowerCase();
  if (status !== "payment_received") return false;

  const { rows: accepted } = await pool.query(
    `SELECT 1 FROM order_events
     WHERE order_id = $1 AND stage = 'order_accepted'
     LIMIT 1`,
    [orderId],
  );
  if (accepted.length) {
    await pool.query(
      `UPDATE orders
       SET fulfillment_status = 'order_accepted', updated_at = NOW()
       WHERE id = $1 AND fulfillment_status = 'payment_received'`,
      [orderId],
    );
    return true;
  }

  await OrderHandler.orderEvent({
    order_id: String(orderId),
    event_type: "acceptance",
    stage: "order_accepted",
    actor_type: "system",
    actor_id: String(options.customerId),
    outcome: "success",
    notes: "Auto-accepted: invoice already priced and paid by the customer",
    meta: JSON.stringify({
      auto_accepted: true,
      reason: "chat_invoice_paid",
      shipping_fee_status: "set",
    }),
  });
  await pool.query(
    `UPDATE orders
     SET fulfillment_status = 'order_accepted', updated_at = NOW()
     WHERE id = $1 AND fulfillment_status = 'payment_received'`,
    [orderId],
  );
  return true;
}

/** Heal older paid invoice orders still stuck on payment_received. */
export async function ensureInvoiceOrderAutoAccepted(orderId: unknown): Promise<boolean> {
  const id = Number(orderId);
  if (!Number.isFinite(id) || id <= 0) return false;
  const pool = await db();
  const { rows } = await pool.query<{
    fulfillment_status: string | null;
    customer_id: string | number | null;
    meta: unknown;
  }>(
    `SELECT o.fulfillment_status, o.customer_id, e.meta
     FROM orders o
     LEFT JOIN LATERAL (
       SELECT meta FROM order_events
       WHERE order_id = o.id AND stage = 'payment_received'
       ORDER BY id ASC
       LIMIT 1
     ) e ON TRUE
     WHERE o.id = $1
     LIMIT 1`,
    [id],
  );
  const row = rows[0];
  if (!row) return false;
  if (String(row.fulfillment_status ?? "").trim().toLowerCase() !== "payment_received") {
    return false;
  }
  let meta: Record<string, unknown> = {};
  try {
    const raw = row.meta;
    meta = typeof raw === "string" ? JSON.parse(raw) : ((raw as Record<string, unknown>) ?? {});
  } catch {
    meta = {};
  }
  const feeStatus = String(meta.shipping_fee_status ?? "").trim().toLowerCase();
  if (feeStatus !== "set") return false;
  return autoAcceptInvoicePaidOrder({
    orderId: id,
    customerId: row.customer_id ?? 0,
    shippingFeeFixed: true,
  });
}
