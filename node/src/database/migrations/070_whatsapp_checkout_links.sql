CREATE TABLE IF NOT EXISTS whatsapp_checkout_links (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expired_at TIMESTAMPTZ
);

ALTER TABLE whatsapp_checkout_links
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE whatsapp_checkout_links
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'whatsapp_checkout_links'
      AND column_name = 'used_at'
  ) THEN
    UPDATE whatsapp_checkout_links
       SET expired_at = used_at
     WHERE expired_at IS NULL
       AND used_at IS NOT NULL;
  END IF;
END $$;
