-- Vendor WhatsApp Business connections (Embedded Signup) + single-use connect tickets.

CREATE TABLE IF NOT EXISTS whatsapp_connect_tickets (
  id BIGSERIAL PRIMARY KEY,
  ticket TEXT NOT NULL UNIQUE,
  vendor_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_connect_tickets_vendor
  ON whatsapp_connect_tickets (vendor_id);

CREATE INDEX IF NOT EXISTS idx_whatsapp_connect_tickets_expires
  ON whatsapp_connect_tickets (expires_at);

CREATE TABLE IF NOT EXISTS whatsapp_vendor_connections (
  id BIGSERIAL PRIMARY KEY,
  vendor_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  waba_id TEXT,
  phone_number_id TEXT,
  business_id TEXT,
  business_name TEXT,
  phone_number TEXT,
  access_token_encrypted TEXT,
  access_token_iv TEXT,
  access_token_tag TEXT,
  status TEXT NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'pending', 'disconnected', 'failed')),
  connected_at TIMESTAMPTZ,
  disconnected_at TIMESTAMPTZ,
  last_event TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_vendor_connections_status
  ON whatsapp_vendor_connections (status);
