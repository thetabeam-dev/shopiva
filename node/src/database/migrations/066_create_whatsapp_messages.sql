CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id BIGSERIAL PRIMARY KEY,
    wa_message_id VARCHAR(255) NOT NULL UNIQUE,
    direction VARCHAR(16) NOT NULL CHECK (direction IN ('inbound', 'outbound', 'status')),
    wa_from VARCHAR(32),
    message_type VARCHAR(32),
    body TEXT,
    status VARCHAR(32),
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_from ON whatsapp_messages (wa_from);
