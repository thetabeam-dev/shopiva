-- Platform promo discount recorded per order (naira).
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS promo_name TEXT;
