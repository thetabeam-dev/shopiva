import test from "node:test";
import assert from "node:assert/strict";
import {
  clipboardToken,
  isDeferredToken,
  parseDestinationPath,
} from "../dist/services/deferredLinks.js";
import {
  deferredLinkRateLimited,
  resetDeferredLinkRateLimit,
} from "../dist/controllers/deferredLinks.js";

test("parses supported deferred destinations", () => {
  assert.deepEqual(parseDestinationPath("/product/123"), {
    kind: "product",
    productId: "123",
    path: "/product/123",
  });
  assert.deepEqual(parseDestinationPath("/shop/raspberrys-cakes"), {
    kind: "shop",
    shopKey: "raspberrys-cakes",
    path: "/shop/raspberrys-cakes",
  });
  assert.deepEqual(parseDestinationPath("/order/44"), {
    kind: "order",
    orderId: "44",
    path: "/order/44",
  });
  assert.deepEqual(parseDestinationPath("/referral/WELCOME1"), {
    kind: "referral",
    referralCode: "WELCOME1",
    path: "/referral/WELCOME1",
  });
  assert.equal(parseDestinationPath("/order/signed-token-value"), null);
  assert.equal(parseDestinationPath("https://evil.example/product/1"), null);
});

test("accepts clipboard tokens and rejects short values", () => {
  const token = "abcdefghijklmnopqrstuvwx";
  assert.equal(isDeferredToken(token), true);
  assert.equal(isDeferredToken(clipboardToken(token)), true);
  assert.equal(isDeferredToken("short"), false);
});

test("rate limits repeated deferred-link attempts", () => {
  resetDeferredLinkRateLimit();
  const now = Date.now();
  for (let i = 0; i < 3; i += 1) {
    assert.equal(deferredLinkRateLimited("resolve:test", 3, now + i), false);
  }
  assert.equal(deferredLinkRateLimited("resolve:test", 3, now + 4), true);
  resetDeferredLinkRateLimit();
});
