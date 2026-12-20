CREATE TABLE IF NOT EXISTS whatsapp_chat_registrations (
  phone_e164 TEXT PRIMARY KEY,
  phone_subscriber TEXT,
  bsuid TEXT,
  first_name TEXT,
  step TEXT NOT NULL CHECK (step IN ('first_name', 'last_name')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_chat_registrations_subscriber
  ON whatsapp_chat_registrations (phone_subscriber);
