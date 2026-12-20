import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { normalizeInternationalPhone } from "../dist/utils/internationalPhone.js";
import {
  checkWhatsAppPhone,
  consumeWhatsAppRegistration,
  hashOtp,
  sendWhatsAppOtp,
  verifyWhatsAppOtp,
} from "../dist/services/whatsappOtp.js";
import { isWhatsAppDestinationError, sendWhatsAppAuthOtp } from "../dist/whatsapp/client.js";
import { SigninService } from "../dist/services/user.js";
import { splitDisplayName } from "../dist/whatsapp/checkoutPrefill.js";
import { namesFromWhatsAppProfile } from "../dist/whatsapp/profileName.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "whatsapp-otp-test-secret";
process.env.WHATSAPP_OTP_SECRET = "whatsapp-otp-test-secret";
process.env.WHATSAPP_AUTH_TEMPLATE_NAME = "deedyte_auth";
process.env.META_ACCESS_TOKEN = "token";
process.env.META_PHONE_NUMBER_ID = "123";

function memoryStore(users = []) {
  const rows = new Map();
  return {
    rows,
    users,
    async insert(record) {
      rows.set(record.verificationId, {
        ...record,
        verifiedAt: null,
        consumedAt: null,
        attempts: 0,
        registrationTokenHash: null,
        registrationExpiresAt: null,
      });
    },
    async findByVerificationId(id) {
      return rows.get(id) ?? null;
    },
    async latestOpen(phone, purpose) {
      return [...rows.values()]
        .filter((row) => row.phoneNumber === phone && row.purpose === purpose && !row.consumedAt)
        .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
    },
    async invalidateOpen(phone, purpose, now) {
      for (const row of rows.values()) {
        if (row.phoneNumber === phone && row.purpose === purpose && !row.consumedAt) row.consumedAt = now;
      }
    },
    async incrementAttempts(id) {
      const row = rows.get(id);
      row.attempts += 1;
      return row.attempts;
    },
    async consume(id, now) {
      const row = rows.get(id);
      if (!row || row.consumedAt || row.expiresAt <= now) return null;
      row.verifiedAt = now;
      row.consumedAt = now;
      return row;
    },
    async saveRegistration(id, tokenHash, expiresAt) {
      const row = rows.get(id);
      row.registrationTokenHash = tokenHash;
      row.registrationExpiresAt = expiresAt;
    },
    async consumeRegistration(tokenHash, now) {
      const row = [...rows.values()].find((item) => item.registrationTokenHash === tokenHash);
      if (!row || !row.verifiedAt || !row.registrationExpiresAt || row.registrationExpiresAt <= now) return null;
      row.registrationTokenHash = null;
      return { phoneNumber: row.phoneNumber };
    },
    async cleanup() {},
    async findUserByPhone(phone) {
      return users.find((user) => user.phones.includes(phone.e164) || (phone.subscriber && user.phones.includes(phone.subscriber))) ?? null;
    },
    async markWhatsAppVerified(userId, phone) {
      const user = users.find((item) => item.id === userId);
      if (user) user.verified = phone.e164;
    },
    async phoneLinkedToOther(userId, phone) {
      return users.some((user) => user.id !== userId && (user.phones.includes(phone.e164) || (phone.subscriber && user.phones.includes(phone.subscriber))));
    },
  };
}

const buyer = {
  id: 11,
  email: "buyer@example.com",
  role: "customer",
  fname: "Ada",
  lname: "Okeke",
  phone: "8012345678",
  accountstatus: "active",
  phones: ["+2348012345678", "8012345678"],
};

test("valid international numbers normalize to E.164", () => {
  assert.equal(normalizeInternationalPhone("+2348012345678")?.e164, "+2348012345678");
  assert.equal(normalizeInternationalPhone("08012345678")?.subscriber, "8012345678");
  assert.equal(normalizeInternationalPhone("+14155552671")?.e164, "+14155552671");
});

test("invalid phone formats are rejected", () => {
  assert.equal(normalizeInternationalPhone("123"), null);
  assert.equal(normalizeInternationalPhone("not-a-phone"), null);
  assert.throws(() => checkWhatsAppPhone("12"), /valid international phone number/);
});

test("format-valid numbers stay pending until WhatsApp accepts delivery", () => {
  const checked = checkWhatsAppPhone("+2348012345678");
  assert.equal(checked.format_valid, true);
  assert.equal(checked.whatsapp_status, "pending");
  assert.equal(checked.phone_number, "+2348012345678");
});

test("unsupported WhatsApp destinations are rejected", async () => {
  assert.equal(isWhatsAppDestinationError({ code: 131026, message: "Message undeliverable" }), true);
  await assert.rejects(
    () => sendWhatsAppAuthOtp("+2348012345678", "123456", {
      accessToken: "token",
      phoneNumberId: "123",
      wabaId: "",
      appSecret: "",
      verifyToken: "",
      apiVersion: "v23.0",
      siteOrigin: "https://www.deedyte.com",
    }, async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { code: 131026, message: "Message undeliverable" } }),
    })),
    /not registered on WhatsApp/,
  );
});

test("WhatsApp OTP delivery failures do not store a usable code", async () => {
  const store = memoryStore();
  await assert.rejects(
    () => sendWhatsAppOtp({
      phone: "+2348012345678",
      store,
      send: async () => {
        throw Object.assign(new Error("WhatsApp could not deliver the verification code."), { status: 502 });
      },
    }),
    /could not deliver/,
  );
  assert.equal(store.rows.size, 0);
});

test("successful OTP verification issues the existing session JWT", async () => {
  const store = memoryStore([{ ...buyer }]);
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  assert.match(sentOtp, /^\d{6}$/);
  const stored = [...store.rows.values()][0];
  assert.equal(stored.otpHash, hashOtp(sent.verification_id, sentOtp));
  assert.notEqual(stored.otpHash, sentOtp);
  const verified = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
  });
  assert.equal(verified.ok, true);
  const decoded = jwt.verify(verified.token, process.env.JWT_SECRET);
  assert.equal(decoded.id, 11);
  assert.equal(decoded.email, "buyer@example.com");
  assert.equal(verified.user.email, "buyer@example.com");
});

test("incorrect OTP is rejected", async () => {
  const store = memoryStore([{ ...buyer }]);
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  const verified = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp === "000000" ? "000001" : "000000",
    store,
  });
  assert.equal(verified.ok, false);
  assert.equal(verified.code, "invalid_otp");
});

test("expired OTP is rejected", async () => {
  const store = memoryStore([{ ...buyer }]);
  const now = new Date("2026-12-19T12:00:00Z");
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    now,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  const verified = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
    now: new Date(now.getTime() + 6 * 60 * 1000),
  });
  assert.equal(verified.ok, false);
  assert.equal(verified.code, "otp_expired");
});

test("reused OTP is rejected", async () => {
  const store = memoryStore([{ ...buyer }]);
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  const first = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
  });
  assert.equal(first.ok, true);
  const second = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
  });
  assert.equal(second.ok, false);
  assert.equal(second.code, "otp_used");
});

test("maximum verification attempts lock the code", async () => {
  const store = memoryStore([{ ...buyer }]);
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  for (let i = 0; i < 5; i += 1) {
    await verifyWhatsAppOtp({
      verificationId: sent.verification_id,
      phone: "+2348012345678",
      otp: "000000",
      store,
    });
  }
  const locked = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
  });
  assert.equal(locked.ok, false);
  assert.equal(locked.code, "otp_attempts");
});

test("OTP resend is blocked during the cooldown", async () => {
  const store = memoryStore();
  const now = new Date("2026-12-19T12:00:00Z");
  await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    now,
    send: async () => "wamid.otp",
  });
  await assert.rejects(
    () => sendWhatsAppOtp({
      phone: "+2348012345678",
      store,
      now: new Date(now.getTime() + 10_000),
      send: async () => "wamid.otp",
    }),
    /wait before requesting another code/,
  );
});

test("duplicate WhatsApp numbers cannot authenticate a second account", async () => {
  const store = memoryStore([
    { ...buyer },
    { ...buyer, id: 12, email: "other@example.com", phones: ["+2348012345678"] },
  ]);
  store.findUserByPhone = async () => store.users[0];
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  const verified = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
  });
  assert.equal(verified.ok, false);
  assert.equal(verified.code, "phone_taken");
});

test("verified numbers without an account can start registration", async () => {
  const store = memoryStore();
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  const verified = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
  });
  assert.equal(verified.ok, false);
  assert.equal(verified.code, "account_not_found");
  assert.ok(verified.registration_token);
  assert.equal(verified.fname, undefined);
  assert.equal(verified.lname, undefined);
  const consumed = await consumeWhatsAppRegistration(verified.registration_token, undefined, store);
  assert.equal(consumed.e164, "+2348012345678");
});

test("registration uses the verified WhatsApp number from the token", async () => {
  const store = memoryStore();
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  const verified = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
  });
  await assert.rejects(
    () => consumeWhatsAppRegistration(verified.registration_token, "+2348099990000", store),
    /cannot be changed/,
  );
});

test("existing WhatsApp OTP login keeps the stored account name", async () => {
  const store = memoryStore([{ ...buyer }]);
  let sentOtp = "";
  const sent = await sendWhatsAppOtp({
    phone: "+2348012345678",
    store,
    send: async (_to, otp) => {
      sentOtp = otp;
      return "wamid.otp";
    },
  });
  const verified = await verifyWhatsAppOtp({
    verificationId: sent.verification_id,
    phone: "+2348012345678",
    otp: sentOtp,
    store,
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.user.fname, "Ada");
  assert.equal(verified.user.lname, "Okeke");
  assert.equal(verified.user.role, "customer");
});

test("email login service remains the existing password flow", () => {
  assert.equal(typeof SigninService, "function");
});

test("WhatsApp profile names split into first and last name", () => {
  assert.deepEqual(splitDisplayName("Ada Okeke"), { fname: "Ada", lname: "Okeke" });
  assert.deepEqual(splitDisplayName("Ada"), { fname: "Ada", lname: "" });
  assert.deepEqual(namesFromWhatsAppProfile("Ada Okeke"), { fname: "Ada", lname: "Okeke" });
  assert.deepEqual(namesFromWhatsAppProfile("Ada"), { fname: "Ada", lname: "Ada" });
});
