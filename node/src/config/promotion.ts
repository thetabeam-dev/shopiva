export type PromotionType = "FIXED" | "PERCENTAGE";

export type PromotionConfig = {
  enabled: boolean;
  name: string;
  type: PromotionType;
  minimumOrderAmount: number;
  discountAmount: number;
  discountPercentage: number;
  maximumDiscount: number;
  /** How often the buyer home claim modal may reappear after dismiss. */
  claimIntervalHours: number;
  claimIntervalMs: number;
};

function envBool(raw: string | undefined, fallback = false): boolean {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!value) return fallback;
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

function envNumber(raw: string | undefined, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function getPromotionConfig(): PromotionConfig {
  const typeRaw = String(process.env.PROMO_TYPE ?? "FIXED").trim().toUpperCase();
  const type: PromotionType = typeRaw === "PERCENTAGE" ? "PERCENTAGE" : "FIXED";
  const claimIntervalHours = Math.max(0, envNumber(process.env.PROMO_CLAIM_INTERVAL_HOURS, 24));
  return {
    enabled: envBool(process.env.PROMO_ENABLED, false),
    name: String(process.env.PROMO_NAME ?? "").trim() || "PROMO",
    type,
    minimumOrderAmount: Math.max(0, envNumber(process.env.PROMO_MIN_ORDER_AMOUNT, 0)),
    discountAmount: Math.max(0, envNumber(process.env.PROMO_DISCOUNT_AMOUNT, 0)),
    discountPercentage: Math.max(0, envNumber(process.env.PROMO_DISCOUNT_PERCENTAGE, 0)),
    maximumDiscount: Math.max(0, envNumber(process.env.PROMO_MAX_DISCOUNT, 0)),
    claimIntervalHours,
    claimIntervalMs: Math.round(claimIntervalHours * 60 * 60 * 1000),
  };
}

/**
 * Platform promo discount against merchandise subtotal (naira).
 * Never exceeds the configured max or the subtotal itself.
 */
export function calculateDiscount(subtotal: number): number {
  const promo = getPromotionConfig();
  const goods = Number(subtotal);
  if (!promo.enabled || !Number.isFinite(goods) || goods <= 0) return 0;
  if (goods < promo.minimumOrderAmount) return 0;

  let discount = 0;
  if (promo.type === "FIXED") {
    discount = promo.discountAmount;
  } else if (promo.type === "PERCENTAGE") {
    discount = goods * (promo.discountPercentage / 100);
  }

  if (!Number.isFinite(discount) || discount <= 0) return 0;
  const cappedMax = promo.maximumDiscount > 0 ? promo.maximumDiscount : discount;
  return Math.min(discount, cappedMax, goods);
}

export type FreeShippingConfig = {
  enabled: boolean;
  minimumOrderAmount: number;
  maximumSubsidy: number;
};

export type FreeShippingResult = {
  eligible: boolean;
  originalShippingFee: number;
  shippingSubsidy: number;
  customerShippingFee: number;
};

export function getFreeShippingConfig(): FreeShippingConfig {
  return {
    enabled: envBool(process.env.FREE_SHIPPING_ENABLED, false),
    minimumOrderAmount: Math.max(0, envNumber(process.env.FREE_SHIPPING_MIN_ORDER_AMOUNT, 0)),
    maximumSubsidy: Math.max(0, envNumber(process.env.FREE_SHIPPING_MAX_SUBSIDY, 0)),
  };
}

/**
 * Platform shipping subsidy. Buyer pays less shipping; vendor fee stays full.
 */
export function calculateFreeShipping({
  subtotal,
  shippingFee,
}: {
  subtotal: number;
  shippingFee: number;
}): FreeShippingResult {
  const goods = Number(subtotal);
  const ship = Math.max(0, Number(shippingFee) || 0);
  const cfg = getFreeShippingConfig();

  if (!cfg.enabled || !Number.isFinite(goods) || goods < cfg.minimumOrderAmount || !(ship > 0)) {
    return {
      eligible: false,
      originalShippingFee: ship,
      shippingSubsidy: 0,
      customerShippingFee: ship,
    };
  }

  const maxSubsidy = cfg.maximumSubsidy > 0 ? cfg.maximumSubsidy : ship;
  const subsidy = Math.min(ship, maxSubsidy);
  return {
    eligible: subsidy > 0,
    originalShippingFee: ship,
    shippingSubsidy: subsidy,
    customerShippingFee: Math.max(0, ship - subsidy),
  };
}

/** Split a cart-level discount across shop subtotals so shares sum exactly. */
export function allocateDiscount(
  subtotals: number[],
  totalDiscount: number,
): number[] {
  const cleaned = subtotals.map((n) => Math.max(0, Number(n) || 0));
  const goods = cleaned.reduce((sum, n) => sum + n, 0);
  const discount = Math.min(Math.max(0, Number(totalDiscount) || 0), goods);
  if (!(discount > 0) || !(goods > 0)) return cleaned.map(() => 0);

  const shares = cleaned.map((sub) => (sub / goods) * discount);
  const rounded = shares.map((n) => Math.round(n * 100) / 100);
  const roundedSum = rounded.reduce((sum, n) => sum + n, 0);
  const drift = Math.round((discount - roundedSum) * 100) / 100;
  if (drift !== 0 && rounded.length) {
    let maxIdx = 0;
    let maxValue = cleaned[0] ?? 0;
    for (let i = 1; i < cleaned.length; i += 1) {
      const value = cleaned[i] ?? 0;
      if (value > maxValue) {
        maxValue = value;
        maxIdx = i;
      }
    }
    const current = rounded[maxIdx] ?? 0;
    rounded[maxIdx] = Math.max(0, Math.round((current + drift) * 100) / 100);
  }
  return rounded;
}
