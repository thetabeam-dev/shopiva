import test from "node:test";
import assert from "node:assert/strict";
import { isPlaceholderEmail, paystackCustomerEmail, storedUserEmail } from "../dist/utils/userEmail.js";

test("WhatsApp placeholder emails are not stored as customer emails", () => {
  assert.equal(isPlaceholderEmail("phone.8032639894@deedyte.com"), true);
  assert.equal(storedUserEmail("phone.8032639894@deedyte.com"), null);
  assert.equal(storedUserEmail(""), null);
  assert.equal(storedUserEmail("  "), null);
  assert.equal(storedUserEmail("Buyer@Example.com"), "buyer@example.com");
});

test("Paystack still receives an email when the user row has none", () => {
  assert.equal(paystackCustomerEmail(null, "8032639894"), "phone.8032639894@deedyte.com");
  assert.equal(paystackCustomerEmail("buyer@example.com", "8032639894"), "buyer@example.com");
});
