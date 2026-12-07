-- Platform free-shipping subsidy recorded per order (naira).
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS shipping_subsidy NUMERIC(12,2) NOT NULL DEFAULT 0;
