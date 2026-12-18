CREATE TABLE IF NOT EXISTS whatsapp_customer_identities (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164 TEXT,
  phone_subscriber TEXT,
  bsuid TEXT,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT whatsapp_customer_identities_user_unique UNIQUE (user_id),
  CONSTRAINT whatsapp_customer_identities_phone_unique UNIQUE (phone_subscriber),
  CONSTRAINT whatsapp_customer_identities_bsuid_unique UNIQUE (bsuid),
  CONSTRAINT whatsapp_customer_identities_present CHECK (
    phone_subscriber IS NOT NULL OR bsuid IS NOT NULL
  )
);

CREATE TABLE IF NOT EXISTS account_activations (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_activations_user_id
  ON account_activations (user_id);
