CREATE TABLE IF NOT EXISTS whatsapp_login_jti (
  jti TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_url TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_login_jti_user_id
  ON whatsapp_login_jti (user_id);

CREATE INDEX IF NOT EXISTS idx_whatsapp_login_jti_expires_at
  ON whatsapp_login_jti (expires_at);
