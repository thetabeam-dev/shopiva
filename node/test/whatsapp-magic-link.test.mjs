import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import {
  createMagicLink,
  exchangeMagicLink,
  readWhatsAppLoginJwt,
  safeMagicRedirect,
  WHATSAPP_LOGIN_PURPOSE,
} from "../dist/services/whatsappMagicLink.js";
import {
  ExchangeWhatsAppMagicLinkController,
  GenerateWhatsAppMagicLinkController,
  magicLinkRateLimited,
  resetMagicLinkRateLimit,
} from "../dist/controllers/whatsappMagicLink.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "magic-link-test-secret";
process.env.SITE_URL = "https://www.deedyte.com";

function memoryStore(users) {
  const tokens = new Map();
  return {
    tokens,
    async findUserByWhatsAppId(waId) {
      return users.find((user) => user.waIds.includes(waId)) ?? null;
    },
    async findUserById(userId) {
      return users.find((user) => user.id === userId) ?? null;
    },
    async insert(input) {
      tokens.set(input.jti, {
        userId: input.userId,
        redirectUrl: input.redirectUrl,
        expiresAt: input.expiresAt.getTime(),
        usedAt: null,
      });
    },
    async consume(jti, now) {
      const row = tokens.get(jti);
      if (!row || row.expiresAt <= now.getTime()) return null;
      row.usedAt = row.usedAt ?? now.getTime();
      return { userId: row.userId, redirectUrl: row.redirectUrl };
    },
  };
}

const buyer = {
  id: 11,
  email: "buyer@example.com",
  role: "customer",
  fname: "Ada",
  lname: "Okeke",
  waIds: ["2348012345678"],
};

const vendor = {
  id: 22,
  email: "vendor@example.com",
  role: "entrepreneur",
  fname: "Bola",
  lname: "Ade",
  waIds: ["2348099990000"],
};

function response() {
  const out = { statusCode: 200, body: null };
  return {
    out,
    status(code) { out.statusCode = code; return this; },
    json(value) { out.body = value; return this; },
  };
}

test("buyer and vendor redirects stay on approved DeeDyte routes", () => {
  assert.equal(safeMagicRedirect("/orders", "customer"), "/activities/orders");
  assert.equal(safeMagicRedirect("/checkout?choice=pickup", "customer"), "/checkouts?choice=pickup");
  assert.equal(safeMagicRedirect("/wallet", "customer"), "/wallet");
  assert.equal(safeMagicRedirect("/vendor/orders", "entrepreneur"), "/entrepreneur/orders");
  assert.equal(safeMagicRedirect("/entrepreneur/orders", "entrepreneur"), "/entrepreneur/orders");
  assert.equal(safeMagicRedirect("https://evil.example/wallet", "customer"), null);
  assert.equal(safeMagicRedirect("//evil.example", "customer"), null);
  assert.equal(safeMagicRedirect("/entrepreneur/orders", "customer"), "/entrepreneur/orders");
  assert.equal(safeMagicRedirect("/activities/orders", "entrepreneur"), "/activities/orders");
});

test("successful WhatsApp authentication creates a session for the matched role", async () => {
  const store = memoryStore([buyer]);
  const created = await createMagicLink({ waId: "2348012345678", redirectUrl: "/orders" }, store);
  assert.equal(created.ok, true);
  const token = new URL(created.url).searchParams.get("token");
  const claims = readWhatsAppLoginJwt(token);
  assert.equal(claims.purpose, WHATSAPP_LOGIN_PURPOSE);
  assert.equal(claims.sub, "11");
  assert.equal(claims.redirect, "/activities/orders");
  assert.equal(typeof claims.jti, "string");
  assert.equal(typeof claims.iat, "number");
  assert.equal(typeof claims.exp, "number");
  assert.equal(claims.exp - claims.iat, 120);
  assert.equal(store.tokens.has(claims.jti), true);

  const exchanged = await exchangeMagicLink(token, store);
  assert.equal(exchanged.ok, true);
  assert.equal(exchanged.role, "customer");
  assert.equal(exchanged.redirect, "/activities/orders");
  const decoded = jwt.verify(exchanged.token, process.env.JWT_SECRET);
  assert.equal(decoded.id, 11);
  assert.equal(decoded.email, "buyer@example.com");
  assert.equal(decoded.purpose, undefined);
});

test("vendor magic link keeps the entrepreneur role", async () => {
  const store = memoryStore([vendor]);
  const created = await createMagicLink({
    waId: "2348099990000",
    redirectUrl: "/vendor/dashboard",
  }, store);
  assert.equal(created.ok, true);
  const token = new URL(created.url).searchParams.get("token");
  const exchanged = await exchangeMagicLink(token, store);
  assert.equal(exchanged.ok, true);
  assert.equal(exchanged.role, "entrepreneur");
  assert.equal(exchanged.redirect, "/entrepreneur");
});

test("phone-only WhatsApp accounts can sign in without an email", async () => {
  const phoneOnly = {
    id: 33,
    email: null,
    role: "customer",
    fname: "Kelvin",
    lname: "Anaedum",
    waIds: ["2349044741976"],
  };
  const store = memoryStore([phoneOnly]);
  const created = await createMagicLink({ waId: "2349044741976", redirectUrl: "/orders" }, store);
  assert.equal(created.ok, true);
  const token = new URL(created.url).searchParams.get("token");
  const exchanged = await exchangeMagicLink(token, store);
  assert.equal(exchanged.ok, true);
  assert.equal(exchanged.user.id, 33);
  assert.equal(exchanged.user.email, null);
});

test("unknown WhatsApp IDs do not create accounts", async () => {
  const store = memoryStore([buyer]);
  const created = await createMagicLink({ waId: "2348000000000", redirectUrl: "/wallet" }, store);
  assert.equal(created.ok, false);
  assert.equal(created.status, 404);
  assert.equal(store.tokens.size, 0);
});

test("unauthorized redirect destinations are rejected", async () => {
  const store = memoryStore([buyer, vendor]);
  const external = await createMagicLink({
    waId: "2348012345678",
    redirectUrl: "https://evil.example/phish",
  }, store);
  const privilege = await createMagicLink({
    waId: "2348012345678",
    redirectUrl: "/entrepreneur/orders",
  }, store);
  assert.equal(external.ok, false);
  assert.equal(privilege.ok, true);
  assert.equal(store.tokens.size, 1);
});

test("invalid, expired, and wrong-purpose JWTs are rejected", async () => {
  const store = memoryStore([buyer]);
  assert.equal((await exchangeMagicLink("nope", store)).ok, false);

  const expired = jwt.sign(
    { purpose: WHATSAPP_LOGIN_PURPOSE, redirect: "/wallet" },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: -10, subject: "11", jwtid: "expiredjti" },
  );
  assert.equal((await exchangeMagicLink(expired, store)).ok, false);

  const session = jwt.sign({ id: 11, email: "buyer@example.com" }, process.env.JWT_SECRET, { expiresIn: "7d" });
  assert.equal((await exchangeMagicLink(session, store)).ok, false);

  const fresh = await createMagicLink({ waId: "2348012345678", redirectUrl: "/wallet" }, store);
  const freshToken = new URL(fresh.url).searchParams.get("token");
  assert.equal((await exchangeMagicLink(freshToken, store)).ok, true);
  assert.equal((await exchangeMagicLink(freshToken, store)).ok, true);
});

test("a WhatsApp login token can be exchanged again until it expires", async () => {
  const store = memoryStore([buyer]);
  const created = await createMagicLink({ waId: "2348012345678", redirectUrl: "/wallet" }, store);
  const token = new URL(created.url).searchParams.get("token");
  const results = await Promise.all([
    exchangeMagicLink(token, store),
    exchangeMagicLink(token, store),
  ]);
  assert.equal(results.filter((result) => result.ok).length, 2);
});

test("generate endpoint rejects unauthenticated WhatsApp ID requests", async () => {
  resetMagicLinkRateLimit();
  const res = response();
  await GenerateWhatsAppMagicLinkController({
    body: { wa_id: "2348012345678", redirect_url: "/wallet" },
    headers: {},
    ip: "127.0.0.1",
    socket: {},
  }, res);
  assert.equal(res.out.statusCode, 401);
});

test("exchange endpoint rate limiting stops repeated attempts", async () => {
  resetMagicLinkRateLimit();
  for (let i = 0; i < 20; i += 1) {
    assert.equal(magicLinkRateLimited("exchange:test", 20, 5_000), false);
  }
  assert.equal(magicLinkRateLimited("exchange:test", 20, 5_000), true);

  resetMagicLinkRateLimit();
  const req = { body: { token: "bad" }, headers: {}, ip: "10.0.0.8", socket: {} };
  for (let i = 0; i < 20; i += 1) {
    const res = response();
    await ExchangeWhatsAppMagicLinkController(req, res);
    assert.notEqual(res.out.statusCode, 429);
  }
  const limited = response();
  await ExchangeWhatsAppMagicLinkController(req, limited);
  assert.equal(limited.out.statusCode, 429);
});
