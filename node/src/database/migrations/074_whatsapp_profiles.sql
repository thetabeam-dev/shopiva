CREATE TABLE IF NOT EXISTS whatsapp_profiles (
  phone_e164 TEXT PRIMARY KEY,
  phone_subscriber TEXT,
  profile_name TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_profiles_subscriber
  ON whatsapp_profiles (phone_subscriber);
