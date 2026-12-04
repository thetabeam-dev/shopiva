-- Open invoice requests: no shop at create time; vendor claims via share link.
-- Safe if 058 already created the old NOT NULL vendor/shop columns.

ALTER TABLE invoices
  ALTER COLUMN vendor_id DROP NOT NULL;

ALTER TABLE invoices
  ALTER COLUMN shop_id DROP NOT NULL;

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS share_token VARCHAR(64);

UPDATE invoices
SET share_token = md5(random()::text || id::text || clock_timestamp()::text)
WHERE share_token IS NULL OR share_token = '';

ALTER TABLE invoices
  ALTER COLUMN share_token SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoices_share_token_key'
  ) THEN
    ALTER TABLE invoices ADD CONSTRAINT invoices_share_token_key UNIQUE (share_token);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_invoices_share_token ON invoices (share_token);
