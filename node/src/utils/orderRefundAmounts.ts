/**
 * Buyer-facing refund math: never refund platform-funded promo amounts.
 *
 * orders.amount_paid / shipping_fee are vendor-facing gross figures.
 * discount_amount + shipping_subsidy are what DeeDyte absorbed.
 * The buyer should only get back what they actually paid.
 */

export type OrderMoneyFields = {
  amount_paid?: unknown;
  discount_amount?: unknown;
  shipping_fee?: unknown;
  shipping_subsidy?: unknown;
  total_paid?: unknown;
};

export type BuyerRefundableAmounts = {
  goodsGross: number;
  goodsPaid: number;
  shipGross: number;
  shippingPaid: number;
  discount: number;
  shippingSubsidy: number;
  /** Goods + shipping the buyer paid (excludes escrow fee). */
  totalPaid: number;
};

/**
 * @param shippingOverride Use when refund shipping should follow a payment-time
 *   estimate (e.g. reject before vendor fee is finalized). Subsidy still applies.
 */
export function buyerRefundableAmounts(
  order: OrderMoneyFields,
  opts?: { shippingOverride?: number },
): BuyerRefundableAmounts {
  const goodsGross = Math.max(0, Number(order.amount_paid) || 0);
  const discount = Math.max(0, Number(order.discount_amount) || 0);
  const override = Number(opts?.shippingOverride);
  const shipGross = Math.max(
    0,
    Number.isFinite(override) && override > 0
      ? override
      : Number(order.shipping_fee) || 0,
  );
  const shippingSubsidy = Math.max(0, Number(order.shipping_subsidy) || 0);
  const goodsPaid = Math.max(0, goodsGross - discount);
  const shippingPaid = Math.max(0, shipGross - Math.min(shippingSubsidy, shipGross));
  const storedTotal = Math.max(0, Number(order.total_paid) || 0);
  const computedTotal = goodsPaid + shippingPaid;
  // Prefer stored total_paid when we are not overriding shipping (it is the paid snapshot).
  const totalPaid =
    opts?.shippingOverride != null && Number.isFinite(override) && override >= 0
      ? computedTotal
      : storedTotal > 0
        ? storedTotal
        : computedTotal;

  return {
    goodsGross,
    goodsPaid,
    shipGross,
    shippingPaid,
    discount,
    shippingSubsidy,
    totalPaid,
  };
}
