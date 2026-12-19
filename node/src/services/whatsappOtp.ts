import crypto from "crypto";
import jwt from "jsonwebtoken";
import { db } from "../config/database.js";
import { getJwtSecret } from "../middleware/auth.js";
import { addUserDeviceToken } from "./userDeviceTokens.js";
import { requireInternationalPhone, type NormalizedPhone } from "../utils/internationalPhone.js";

export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const REGISTRATION_TTL_MS = 15 * 60 * 1000;
export const NOT_ON_WHATSAPP =
  "This number is not registered on WhatsApp. Please enter an active WhatsApp number.";

export type OtpPurpose = "login" | "link";

export type OtpRecord = {
  verificationId: string;
  phoneNumber: string;
  otpHash: string;
  purpose: OtpPurpose;
  expiresAt: Date;
  verifiedAt: Date | null;
  consumedAt: Date | null;
  attempts: number;
  createdAt: Date;
  registrationTokenHash: string | null;
  registrationExpiresAt: Date | null;
};

export type AuthUser = {
  id: number;
  email: string;
  role: string | null;
  fname: string | null;
  lname: string | null;
  phone: string | null;
  accountstatus: string | null;
};

export type WhatsAppOtpStore = {
  insert(record: Omit<OtpRecord, "verifiedAt" | "consumedAt" | "attempts" | "registrationTokenHash" | "registrationExpiresAt">): Promise<void>;
  findByVerificationId(verificationId: string): Promise<OtpRecord | null>;
  latestOpen(phoneNumber: string, purpose: OtpPurpose): Promise<OtpRecord | null>;
  invalidateOpen(phoneNumber: string, purpose: OtpPurpose, now: Date): Promise<void>;
  incrementAttempts(verificationId: string): Promise<number>;
  consume(verificationId: string, now: Date): Promise<OtpRecord | null>;
  saveRegistration(verificationId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  consumeRegistration(tokenHash: string, now: Date): Promise<{ phoneNumber: string } | null>;
  cleanup(now: Date): Promise<void>;
  findUserByPhone(phone: NormalizedPhone): Promise<AuthUser | null>;
  markWhatsAppVerified(userId: number, phone: NormalizedPhone): Promise<void>;
  phoneLinkedToOther(userId: number, phone: NormalizedPhone): Promise<boolean>;
};

function otpSecret(): string {
  return process.env.WHATSAPP_OTP_SECRET?.trim() || getJwtSecret();
}

export function hashOtp(verificationId: string, otp: string): string {
  return crypto.createHmac("sha256", otpSecret()).update(`${verificationId}:${otp}`).digest("hex");
}

export function hashRegistrationToken(token: string): string {
  return crypto.createHmac("sha256", otpSecret()).update(`register:${token}`).digest("hex");
}

export function generateOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function publicUser(user: AuthUser): Record<string, unknown> {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    fname: user.fname,
    lname: user.lname,
    phone: user.phone,
  };
}

export async function issueSessionToken(user: AuthUser, fcmToken?: string): Promise<{ token: string; user: Record<string, unknown> }> {
  const token = jwt.sign(
    { id: user.id, email: user.email },
    getJwtSecret(),
    { expiresIn: "7d" },
  );
  if (fcmToken) await addUserDeviceToken(user.id, fcmToken);
  return { token, user: publicUser(user) };
}

export function checkWhatsAppPhone(rawPhone: unknown): {
  ok: true;
  phone_number: string;
  format_valid: true;
  whatsapp_status: "pending";
  message: string;
} {
  const phone = requireInternationalPhone(rawPhone);
  return {
    ok: true,
    phone_number: phone.e164,
    format_valid: true,
    whatsapp_status: "pending",
    message: "WhatsApp eligibility is confirmed when the verification message is accepted for delivery.",
  };
}

export async function sendWhatsAppOtp(input: {
  phone: unknown;
  purpose?: OtpPurpose;
  store: WhatsAppOtpStore;
  send: (to: string, otp: string) => Promise<string>;
  now?: Date;
}): Promise<{
  verification_id: string;
  expires_at: string;
  resend_available_at: string;
  phone_number: string;
  whatsapp_status: "accepted";
}> {
  const phone = requireInternationalPhone(input.phone);
  const purpose = input.purpose ?? "login";
  const now = input.now ?? new Date();
  await input.store.cleanup(now);
  const latest = await input.store.latestOpen(phone.e164, purpose);
  if (latest && now.getTime() - latest.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    throw Object.assign(new Error("Please wait before requesting another code."), {
      status: 429,
      code: "otp_cooldown",
      retry_at: new Date(latest.createdAt.getTime() + OTP_RESEND_COOLDOWN_MS).toISOString(),
    });
  }
  const otp = generateOtp();
  try {
    await input.send(phone.e164, otp);
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error ? Number((error as { status?: number }).status) : 502;
    const code = error && typeof error === "object" && "code" in error ? String((error as { code?: string }).code) : "whatsapp_delivery_failed";
    const message = error instanceof Error ? error.message : "WhatsApp could not deliver the verification code.";
    throw Object.assign(new Error(message), { status: Number.isFinite(status) ? status : 502, code });
  }
  await input.store.invalidateOpen(phone.e164, purpose, now);
  const verificationId = crypto.randomBytes(16).toString("hex");
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
  await input.store.insert({
    verificationId,
    phoneNumber: phone.e164,
    otpHash: hashOtp(verificationId, otp),
    purpose,
    expiresAt,
    createdAt: now,
  });
  return {
    verification_id: verificationId,
    expires_at: expiresAt.toISOString(),
    resend_available_at: new Date(now.getTime() + OTP_RESEND_COOLDOWN_MS).toISOString(),
    phone_number: phone.e164,
    whatsapp_status: "accepted",
  };
}

export async function verifyWhatsAppOtp(input: {
  verificationId: unknown;
  phone: unknown;
  otp: unknown;
  store: WhatsAppOtpStore;
  now?: Date;
  fcmToken?: string;
  linkUserId?: number;
}): Promise<
  | { ok: true; token: string; user: Record<string, unknown> }
  | { ok: true; linked: true; phone_number: string }
  | { ok: false; status: number; code: string; error: string; registration_token?: string; phone_number?: string; expires_at?: string; fname?: string; lname?: string }
> {
  const verificationId = typeof input.verificationId === "string" ? input.verificationId.trim() : "";
  const otp = typeof input.otp === "string" ? input.otp.trim() : "";
  if (!verificationId || !/^\d{6}$/.test(otp)) {
    return { ok: false, status: 400, code: "invalid_otp", error: "Enter the 6-digit code." };
  }
  const phone = requireInternationalPhone(input.phone);
  const now = input.now ?? new Date();
  const record = await input.store.findByVerificationId(verificationId);
  if (!record || record.phoneNumber !== phone.e164) {
    return { ok: false, status: 400, code: "invalid_otp", error: "Invalid or expired code." };
  }
  if (record.consumedAt) {
    return { ok: false, status: 400, code: "otp_used", error: "This code has already been used." };
  }
  if (record.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, status: 400, code: "otp_expired", error: "This code has expired. Request a new one." };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, status: 429, code: "otp_attempts", error: "Too many incorrect attempts. Request a new code." };
  }
  const attempts = await input.store.incrementAttempts(verificationId);
  if (!safeEqual(record.otpHash, hashOtp(verificationId, otp))) {
    if (attempts >= OTP_MAX_ATTEMPTS) {
      return { ok: false, status: 429, code: "otp_attempts", error: "Too many incorrect attempts. Request a new code." };
    }
    return { ok: false, status: 400, code: "invalid_otp", error: "Incorrect code." };
  }
  const consumed = await input.store.consume(verificationId, now);
  if (!consumed) {
    return { ok: false, status: 400, code: "otp_used", error: "This code has already been used." };
  }

  if (input.linkUserId) {
    if (await input.store.phoneLinkedToOther(input.linkUserId, phone)) {
      return { ok: false, status: 409, code: "phone_taken", error: "This WhatsApp number is already linked to another account." };
    }
    await input.store.markWhatsAppVerified(input.linkUserId, phone);
    return { ok: true, linked: true, phone_number: phone.e164 };
  }

  const user = await input.store.findUserByPhone(phone);
  if (!user || String(user.accountstatus ?? "").toLowerCase() === "deleted") {
    if (phone.country !== "NG" || !phone.subscriber) {
      return {
        ok: false,
        status: 404,
        code: "account_not_found",
        error: "No DeeDyte account is linked to this WhatsApp number.",
        phone_number: phone.e164,
      };
    }
    const registrationToken = crypto.randomBytes(24).toString("hex");
    const expiresAt = new Date(now.getTime() + REGISTRATION_TTL_MS);
    await input.store.saveRegistration(verificationId, hashRegistrationToken(registrationToken), expiresAt);
    const { resolveWhatsAppSignupNames } = await import("../whatsapp/profileName.js");
    const split = await resolveWhatsAppSignupNames(phone);
    return {
      ok: false,
      status: 404,
      code: "account_not_found",
      error: "No DeeDyte account is linked to this WhatsApp number. Create an account to continue.",
      registration_token: registrationToken,
      phone_number: phone.e164,
      expires_at: expiresAt.toISOString(),
      ...(split?.fname ? { fname: split.fname, lname: split.lname } : {}),
    };
  }

  if (await input.store.phoneLinkedToOther(user.id, phone)) {
    return { ok: false, status: 409, code: "phone_taken", error: "This WhatsApp number is already linked to another account." };
  }
  await input.store.markWhatsAppVerified(user.id, phone);
  try {
    const { applyWhatsAppProfileName } = await import("../whatsapp/profileName.js");
    const applied = await applyWhatsAppProfileName(user.id, phone);
    if (applied) {
      user.fname = applied.fname;
      if (applied.lname) user.lname = applied.lname;
    }
  } catch (error) {
    console.info(JSON.stringify({
      event: "whatsapp.profile_apply_failed",
      error: error instanceof Error ? error.message : "profile apply failed",
    }));
  }
  const session = await issueSessionToken(user, input.fcmToken);
  return { ok: true, token: session.token, user: session.user };
}

export async function consumeWhatsAppRegistration(
  token: unknown,
  phone: unknown,
  store: WhatsAppOtpStore = databaseOtpStore,
  now = new Date(),
): Promise<NormalizedPhone> {
  const raw = typeof token === "string" ? token.trim() : "";
  if (!raw) throw Object.assign(new Error("WhatsApp verification is required."), { status: 400 });
  const normalized = requireInternationalPhone(phone);
  const consumed = await store.consumeRegistration(hashRegistrationToken(raw), now);
  if (!consumed || consumed.phoneNumber !== normalized.e164) {
    throw Object.assign(new Error("WhatsApp verification expired. Verify the number again."), { status: 400 });
  }
  return normalized;
}

function mapRow(row: Record<string, unknown>): OtpRecord {
  return {
    verificationId: String(row.verification_id),
    phoneNumber: String(row.phone_number),
    otpHash: String(row.otp_hash),
    purpose: row.purpose === "link" ? "link" : "login",
    expiresAt: new Date(String(row.expires_at)),
    verifiedAt: row.verified_at ? new Date(String(row.verified_at)) : null,
    consumedAt: row.consumed_at ? new Date(String(row.consumed_at)) : null,
    attempts: Number(row.attempts ?? 0),
    createdAt: new Date(String(row.created_at)),
    registrationTokenHash: row.registration_token_hash ? String(row.registration_token_hash) : null,
    registrationExpiresAt: row.registration_expires_at ? new Date(String(row.registration_expires_at)) : null,
  };
}

export const databaseOtpStore: WhatsAppOtpStore = {
  async insert(record) {
    const pool = await db();
    await pool.query(
      `INSERT INTO whatsapp_otp_verifications
        (verification_id, phone_number, otp_hash, purpose, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [record.verificationId, record.phoneNumber, record.otpHash, record.purpose, record.expiresAt, record.createdAt],
    );
  },
  async findByVerificationId(verificationId) {
    const pool = await db();
    const { rows } = await pool.query(`SELECT * FROM whatsapp_otp_verifications WHERE verification_id = $1 LIMIT 1`, [verificationId]);
    return rows[0] ? mapRow(rows[0] as Record<string, unknown>) : null;
  },
  async latestOpen(phoneNumber, purpose) {
    const pool = await db();
    const { rows } = await pool.query(
      `SELECT * FROM whatsapp_otp_verifications
       WHERE phone_number = $1 AND purpose = $2 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [phoneNumber, purpose],
    );
    return rows[0] ? mapRow(rows[0] as Record<string, unknown>) : null;
  },
  async invalidateOpen(phoneNumber, purpose, now) {
    const pool = await db();
    await pool.query(
      `UPDATE whatsapp_otp_verifications
       SET consumed_at = $3
       WHERE phone_number = $1 AND purpose = $2 AND consumed_at IS NULL`,
      [phoneNumber, purpose, now],
    );
  },
  async incrementAttempts(verificationId) {
    const pool = await db();
    const { rows } = await pool.query<{ attempts: number }>(
      `UPDATE whatsapp_otp_verifications
       SET attempts = attempts + 1
       WHERE verification_id = $1
       RETURNING attempts`,
      [verificationId],
    );
    return Number(rows[0]?.attempts ?? OTP_MAX_ATTEMPTS);
  },
  async consume(verificationId, now) {
    const pool = await db();
    const { rows } = await pool.query(
      `UPDATE whatsapp_otp_verifications
       SET verified_at = $2, consumed_at = $2
       WHERE verification_id = $1 AND consumed_at IS NULL AND expires_at > $2
       RETURNING *`,
      [verificationId, now],
    );
    return rows[0] ? mapRow(rows[0] as Record<string, unknown>) : null;
  },
  async saveRegistration(verificationId, tokenHash, expiresAt) {
    const pool = await db();
    await pool.query(
      `UPDATE whatsapp_otp_verifications
       SET registration_token_hash = $2, registration_expires_at = $3
       WHERE verification_id = $1`,
      [verificationId, tokenHash, expiresAt],
    );
  },
  async consumeRegistration(tokenHash, now) {
    const pool = await db();
    const { rows } = await pool.query<{ phone_number: string }>(
      `UPDATE whatsapp_otp_verifications
       SET registration_token_hash = NULL
       WHERE registration_token_hash = $1
         AND registration_expires_at > $2
         AND verified_at IS NOT NULL
       RETURNING phone_number`,
      [tokenHash, now],
    );
    return rows[0] ? { phoneNumber: rows[0].phone_number } : null;
  },
  async cleanup(now) {
    const pool = await db();
    await pool.query(
      `DELETE FROM whatsapp_otp_verifications
       WHERE expires_at < $1::timestamptz - INTERVAL '1 day'
          OR (consumed_at IS NOT NULL AND consumed_at < $1::timestamptz - INTERVAL '1 day')`,
      [now],
    );
  },
  async findUserByPhone(phone) {
    const pool = await db();
    const { rows } = await pool.query<AuthUser>(
      `SELECT u.id, u.email, u.role, u.fname, u.lname, u.phone, u.accountstatus
       FROM users u
       LEFT JOIN whatsapp_customer_identities i ON i.user_id = u.id
       WHERE COALESCE(u.accountstatus, 'active') <> 'deleted'
         AND (
           u.whatsapp_number = $1
           OR i.phone_e164 = $1
           OR ($2::text IS NOT NULL AND (u.phone = $2 OR i.phone_subscriber = $2))
         )
       LIMIT 2`,
      [phone.e164, phone.subscriber],
    );
    if (rows.length !== 1) return null;
    return rows[0] ?? null;
  },
  async markWhatsAppVerified(userId, phone) {
    const pool = await db();
    await pool.query(
      `UPDATE users
       SET whatsapp_number = $2,
           whatsapp_verified = true,
           whatsapp_verified_at = NOW(),
           isphoneverified = true,
           phone = COALESCE($3, phone)
       WHERE id = $1`,
      [userId, phone.e164, phone.subscriber],
    );
    if (phone.subscriber) {
      await pool.query(
        `INSERT INTO whatsapp_customer_identities (user_id, phone_e164, phone_subscriber)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET
           phone_e164 = EXCLUDED.phone_e164,
           phone_subscriber = COALESCE(whatsapp_customer_identities.phone_subscriber, EXCLUDED.phone_subscriber),
           verified_at = NOW()`,
        [userId, phone.e164, phone.subscriber],
      );
    }
  },
  async phoneLinkedToOther(userId, phone) {
    const pool = await db();
    const { rows } = await pool.query<{ id: number }>(
      `SELECT u.id
       FROM users u
       LEFT JOIN whatsapp_customer_identities i ON i.user_id = u.id
       WHERE u.id <> $1
         AND (
           u.whatsapp_number = $2
           OR i.phone_e164 = $2
           OR ($3::text IS NOT NULL AND (u.phone = $3 OR i.phone_subscriber = $3))
         )
       LIMIT 1`,
      [userId, phone.e164, phone.subscriber],
    );
    return rows.length > 0;
  },
};

export async function cleanupExpiredWhatsAppOtps(): Promise<void> {
  try {
    await databaseOtpStore.cleanup(new Date());
  } catch (error) {
    console.info(JSON.stringify({
      event: "whatsapp.otp_cleanup_failed",
      error: error instanceof Error ? error.message : "cleanup failed",
    }));
  }
}
