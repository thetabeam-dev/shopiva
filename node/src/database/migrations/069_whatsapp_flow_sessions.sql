CREATE TABLE IF NOT EXISTS whatsapp_flow_sessions (
  token TEXT PRIMARY KEY,
  phone TEXT NOT NULL DEFAULT '',
  bsuid TEXT NOT NULL DEFAULT '',
  screen TEXT NOT NULL CHECK (screen IN ('WELCOME', 'SIGNUP')),
  customer_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_flow_sessions_expires_at
  ON whatsapp_flow_sessions (expires_at);
