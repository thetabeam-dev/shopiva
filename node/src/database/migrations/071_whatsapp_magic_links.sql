CREATE TABLE IF NOT EXISTS whatsapp_magic_links (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  redirect_url TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_magic_links_user_id
  ON whatsapp_magic_links (user_id);

CREATE INDEX IF NOT EXISTS idx_whatsapp_magic_links_expires_at
  ON whatsapp_magic_links (expires_at);
