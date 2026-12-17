CREATE TABLE IF NOT EXISTS product_embeddings (
    product_id INT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
    content_hash TEXT NOT NULL,
    embedding DOUBLE PRECISION[] NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS whatsapp_search_sessions (
    wa_from VARCHAR(32) PRIMARY KEY,
    context JSONB NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_search_sessions_expires
    ON whatsapp_search_sessions (expires_at);
