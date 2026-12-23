-- WhatsApp and phone-only accounts have no email. Keep uniqueness for real addresses.
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;

UPDATE users
SET email = NULL,
    updatedat = NOW()
WHERE email ~* '^phone\.[0-9]+@deedyte\.com$';
