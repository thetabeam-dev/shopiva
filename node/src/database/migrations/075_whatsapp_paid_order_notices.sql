CREATE TABLE IF NOT EXISTS whatsapp_paid_order_notices (
  order_id INTEGER NOT NULL,
  recipient_role VARCHAR(16) NOT NULL CHECK (recipient_role IN ('buyer', 'vendor')),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (order_id, recipient_role)
);
