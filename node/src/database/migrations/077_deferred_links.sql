CREATE TABLE IF NOT EXISTS deferred_links (
  id BIGSERIAL PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  destination TEXT NOT NULL,
  destination_type TEXT NOT NULL,
  source TEXT,
  platform TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deferred_links_expires_at
  ON deferred_links (expires_at);
