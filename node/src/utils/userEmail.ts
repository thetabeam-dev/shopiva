import { formatPhoneNumber } from "./phone.js";

const PLACEHOLDER_EMAIL = /^phone\.\d+@deedyte\.com$/i;

/** Generated WhatsApp/phone placeholders are not real customer emails. */
export function isPlaceholderEmail(value: unknown): boolean {
  return PLACEHOLDER_EMAIL.test(String(value ?? "").trim());
}

/** Persist a real email, or null when the account has none. */
export function storedUserEmail(value: unknown): string | null {
  const email = String(value ?? "").trim().toLowerCase();
  if (!email || isPlaceholderEmail(email)) return null;
  return email;
}

/**
 * Paystack still requires an email to open a customer.
 * Use the stored email when present; otherwise a Paystack-only address that is never saved on the user row.
 */
export function paystackCustomerEmail(email: unknown, phone: unknown): string {
  const stored = storedUserEmail(email);
  if (stored) return stored;
  const subscriber = formatPhoneNumber(phone);
  if (!subscriber) {
    throw new Error("A customer email or phone is required to open a wallet.");
  }
  return `phone.${subscriber}@deedyte.com`;
}
