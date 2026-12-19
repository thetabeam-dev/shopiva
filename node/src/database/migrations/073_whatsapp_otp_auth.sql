ALTER TABLE users
  ADD COLUMN IF NOT EXISTS whatsapp_number TEXT,
  ADD COLUMN IF NOT EXISTS whatsapp_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_verified_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_whatsapp_number_unique
  ON users (whatsapp_number)
  WHERE whatsapp_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS whatsapp_otp_verifications (
  id SERIAL PRIMARY KEY,
  verification_id TEXT NOT NULL UNIQUE,
  phone_number TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  registration_token_hash TEXT UNIQUE,
  registration_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_otp_phone_purpose
  ON whatsapp_otp_verifications (phone_number, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_otp_expires_at
  ON whatsapp_otp_verifications (expires_at);
