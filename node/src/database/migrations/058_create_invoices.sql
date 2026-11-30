-- Standalone invoice requests: customer creates (requested, unclaimed),
-- any vendor who opens the share link claims + fills items/shipping/delivery → awaiting_payment.

CREATE TABLE invoices (
    id BIGSERIAL PRIMARY KEY,
    invoice_no VARCHAR(32) NOT NULL UNIQUE,
    share_token VARCHAR(64) NOT NULL UNIQUE,
    customer_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vendor_id INT REFERENCES users(id) ON DELETE SET NULL,
    shop_id INT REFERENCES shops(id) ON DELETE SET NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'requested'
        CHECK (status IN (
            'requested',
            'awaiting_payment',
            'paid',
            'cancelled',
            'declined'
        )),
    customer_name VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(40) NOT NULL,
    customer_email VARCHAR(255) NOT NULL,
    shipping_address JSONB NOT NULL DEFAULT '{}'::jsonb,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    shipping_fee NUMERIC(15, 2) NOT NULL DEFAULT 0
        CHECK (shipping_fee >= 0),
    delivery_time TEXT,
    delivery_time_key TEXT,
    merchandise_total NUMERIC(15, 2) NOT NULL DEFAULT 0
        CHECK (merchandise_total >= 0),
    tax_total NUMERIC(15, 2) NOT NULL DEFAULT 0
        CHECK (tax_total >= 0),
    total NUMERIC(15, 2) NOT NULL DEFAULT 0
        CHECK (total >= 0),
    issued_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoices_customer_created ON invoices (customer_id, created_at DESC);
CREATE INDEX idx_invoices_vendor_status ON invoices (vendor_id, status, created_at DESC);
CREATE INDEX idx_invoices_shop_status ON invoices (shop_id, status, created_at DESC);
CREATE INDEX idx_invoices_share_token ON invoices (share_token);
