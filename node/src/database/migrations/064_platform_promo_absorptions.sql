-- Platform-funded promo costs absorbed after successful customer payment.
-- Tracks product discount and free-shipping subsidy so finance can see what DeeDyte covers.

CREATE TABLE IF NOT EXISTS platform_promo_absorptions (
  id BIGSERIAL PRIMARY KEY,

  order_id BIGINT NOT NULL
    REFERENCES orders(id) ON DELETE CASCADE,

  customer_id BIGINT
    REFERENCES users(id) ON DELETE SET NULL,

  shop_id BIGINT
    REFERENCES shops(id) ON DELETE SET NULL,

  payment_reference TEXT,

  promo_name TEXT,

  -- Naira amounts the platform absorbs for this order.
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (discount_amount >= 0),

  shipping_subsidy NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (shipping_subsidy >= 0),

  total_absorbed NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (total_absorbed >= 0),

  currency VARCHAR(3) NOT NULL DEFAULT 'NGN',

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT platform_promo_absorptions_order_unique UNIQUE (order_id),
  CONSTRAINT platform_promo_absorptions_total_matches
    CHECK (total_absorbed = discount_amount + shipping_subsidy)
);

CREATE INDEX IF NOT EXISTS idx_platform_promo_absorptions_customer
  ON platform_promo_absorptions(customer_id);

CREATE INDEX IF NOT EXISTS idx_platform_promo_absorptions_shop
  ON platform_promo_absorptions(shop_id);

CREATE INDEX IF NOT EXISTS idx_platform_promo_absorptions_created
  ON platform_promo_absorptions(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_promo_absorptions_payment_reference
  ON platform_promo_absorptions(payment_reference)
  WHERE payment_reference IS NOT NULL;
