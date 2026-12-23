-- 003 and 005 were recorded as executed, but the relations were never created.
CREATE TABLE IF NOT EXISTS shop_accounts (
  id BIGSERIAL PRIMARY KEY,
  shop_id BIGINT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  available_balance DECIMAL(15,2) NOT NULL DEFAULT 0,
  pending_balance DECIMAL(15,2) NOT NULL DEFAULT 0,
  frozen_balance DECIMAL(15,2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'NGN',
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shop_id)
);

CREATE TABLE IF NOT EXISTS shop_account_ledger (
  id BIGSERIAL PRIMARY KEY,
  shop_account_id BIGINT REFERENCES shop_accounts(id) ON DELETE CASCADE,
  source_type VARCHAR(30) NOT NULL
    CHECK (source_type IN (
      'order_payment',
      'escrow_release',
      'refund',
      'dispute_hold',
      'payout',
      'adjustment'
    )),
  source_id BIGINT,
  amount DECIMAL(15,2) NOT NULL,
  direction VARCHAR(10) NOT NULL
    CHECK (direction IN ('credit', 'debit')),
  balance_after DECIMAL(15,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_account_ledger_account_created
  ON shop_account_ledger (shop_account_id, created_at DESC);

INSERT INTO shop_accounts (shop_id, available_balance, pending_balance, currency, status)
SELECT
  s.id,
  COALESCE(w.balance_kobo, 0)::numeric / 100,
  COALESCE((
    SELECT SUM(GREATEST(0, e.amount_held_kobo - e.amount_released_kobo - e.amount_refunded_kobo))
    FROM orders o
    INNER JOIN escrow_transactions e ON e.order_id = o.id
    WHERE o.shop_id = s.id::text
  ), 0)::numeric / 100,
  'NGN',
  'active'
FROM shops s
LEFT JOIN wallets w ON w.user_id = s.ownerid
ON CONFLICT (shop_id) DO NOTHING;

INSERT INTO shop_account_ledger (shop_account_id, source_type, source_id, amount, direction, created_at)
SELECT
  sa.id,
  'order_payment',
  o.id,
  COALESCE(NULLIF(o.total_paid, 0), o.amount_paid, 0),
  'credit',
  COALESCE(o.created_at, now())
FROM orders o
INNER JOIN shop_accounts sa ON sa.shop_id::text = o.shop_id
WHERE o.payment_status IN ('success', 'paid')
  AND COALESCE(NULLIF(o.total_paid, 0), o.amount_paid, 0) > 0
  AND NOT EXISTS (
    SELECT 1
    FROM shop_account_ledger l
    WHERE l.shop_account_id = sa.id
      AND l.source_type = 'order_payment'
      AND l.source_id = o.id
  );

INSERT INTO shop_account_ledger (shop_account_id, source_type, source_id, amount, direction, created_at)
SELECT
  sa.id,
  'refund',
  o.id,
  e.amount_refunded_kobo::numeric / 100,
  'debit',
  COALESCE(e.refunded_at, e.updated_at, o.updated_at, now())
FROM orders o
INNER JOIN escrow_transactions e ON e.order_id = o.id
INNER JOIN shop_accounts sa ON sa.shop_id::text = o.shop_id
WHERE e.amount_refunded_kobo > 0
  AND NOT EXISTS (
    SELECT 1
    FROM shop_account_ledger l
    WHERE l.shop_account_id = sa.id
      AND l.source_type = 'refund'
      AND l.source_id = o.id
  );

INSERT INTO shop_account_ledger (shop_account_id, source_type, source_id, amount, direction, created_at)
SELECT
  sa.id,
  'payout',
  NULL,
  t.amount_kobo::numeric / 100,
  'debit',
  t.created_at
FROM shops s
INNER JOIN shop_accounts sa ON sa.shop_id = s.id
INNER JOIN wallets w ON w.user_id = s.ownerid
INNER JOIN wallet_transactions t ON t.wallet_id = w.id
WHERE t.type = 'withdraw'
  AND t.status = 'success'
  AND t.amount_kobo > 0
  AND NOT EXISTS (
    SELECT 1
    FROM shop_account_ledger l
    WHERE l.shop_account_id = sa.id
      AND l.source_type = 'payout'
      AND l.amount = t.amount_kobo::numeric / 100
      AND l.created_at = t.created_at
  );
