import { db } from "../config/database.js";

type OrderAbsorptionRow = {
  id: string | number;
  customer_id: string | number | null;
  shop_id: string | number | null;
  payment_reference: string | null;
  promo_name: string | null;
  discount_amount: string | number | null;
  shipping_subsidy: string | number | null;
  payment_status: string | null;
  fulfillment_status: string | null;
};

function isPaidOrder(row: OrderAbsorptionRow): boolean {
  const payment = String(row.payment_status ?? "").toLowerCase();
  const fulfillment = String(row.fulfillment_status ?? "").toLowerCase();
  return (
    payment === "success" ||
    payment === "paid" ||
    fulfillment === "payment_received"
  );
}

/**
 * Upsert platform absorption for a paid order from the order's stored
 * discount_amount + shipping_subsidy. No-op when unpaid or both amounts are 0.
 */
export async function recordPlatformPromoAbsorptionForOrder(
  orderId: number | string,
): Promise<void> {
  const id = Number(orderId);
  if (!Number.isFinite(id) || id <= 0) return;

  const pool = await db();
  const { rows } = await pool.query<OrderAbsorptionRow>(
    `SELECT id, customer_id, shop_id, payment_reference, promo_name,
            discount_amount, shipping_subsidy, payment_status, fulfillment_status
     FROM orders
     WHERE id = $1
     LIMIT 1`,
    [id],
  );
  const order = rows[0];
  if (!order || !isPaidOrder(order)) return;

  const discount = Math.max(0, Number(order.discount_amount) || 0);
  const shippingSubsidy = Math.max(0, Number(order.shipping_subsidy) || 0);
  const total = Math.round((discount + shippingSubsidy) * 100) / 100;
  if (!(total > 0)) return;

  const promoName =
    order.promo_name != null && String(order.promo_name).trim()
      ? String(order.promo_name).trim()
      : null;

  await pool.query(
    `INSERT INTO platform_promo_absorptions (
       order_id, customer_id, shop_id, payment_reference, promo_name,
       discount_amount, shipping_subsidy, total_absorbed, currency,
       created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, 'NGN',
       NOW(), NOW()
     )
     ON CONFLICT (order_id) DO UPDATE SET
       customer_id = EXCLUDED.customer_id,
       shop_id = EXCLUDED.shop_id,
       payment_reference = COALESCE(EXCLUDED.payment_reference, platform_promo_absorptions.payment_reference),
       promo_name = COALESCE(EXCLUDED.promo_name, platform_promo_absorptions.promo_name),
       discount_amount = EXCLUDED.discount_amount,
       shipping_subsidy = EXCLUDED.shipping_subsidy,
       total_absorbed = EXCLUDED.total_absorbed,
       updated_at = NOW()`,
    [
      id,
      order.customer_id,
      order.shop_id,
      order.payment_reference,
      promoName,
      discount,
      shippingSubsidy,
      total,
    ],
  );
}
