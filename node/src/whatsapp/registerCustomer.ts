import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "../config/database.js";
import { sendEmail } from "../services/email.js";
import { baseTemplate } from "../templates/email/base.js";
import { findCustomerByIdentity, e164FromWhatsApp, subscriberFromWhatsApp } from "./customerIdentity.js";
import { identityForFlowToken, rememberRegisteredCustomer, type FlowIdentity } from "./flowSession.js";
import { sendWhatsAppMessage } from "./client.js";
import { cleanRegistrationName, registrationNameError } from "./chatRegistration.js";

const ACTIVATION_TTL_MS = 24 * 60 * 60 * 1000;

export type RegisterResult =
  | { ok: true; userId?: string }
  | { ok: false; message: string };

function cleanName(value: unknown): string {
  return cleanRegistrationName(value);
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function activationEmail(fname: string, link: string): string {
  return baseTemplate(`
    <h2>Activate your DeeDyte account</h2>
    <p>Hi ${fname},</p>
    <p>Your DeeDyte account was created from WhatsApp. Use this single-use link to confirm your email. Sign in with your email and your WhatsApp phone number as the password:</p>
    <p><a href="${link}">Activate your account</a></p>
    <p style="font-size: 14px; color: #6b7280;">This link expires in 24 hours. If you did not create a DeeDyte account, you can ignore this email.</p>
  `, "Activate your DeeDyte account");
}

async function sendSignupCredentials(to: string, phone: string): Promise<void> {
  const recipient = to.trim();
  if (!recipient) return;
  const body = [
    "Your DeeDyte account has been created.",
    `password: ${phone}`,
    "",
    "You can sign in with WhatsApp OTP, or change this password in the app.",
  ].join("\n");
  try {
    await sendWhatsAppMessage(recipient, { kind: "text", body });
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.signup_credentials_failed",
      error: error instanceof Error ? error.message : "send failed",
    }));
  }
}

async function issueActivation(userId: number, email: string, fname: string): Promise<void> {
  const token = crypto.randomBytes(32).toString("hex");
  const pool = await db();
  await pool.query(
    `UPDATE account_activations
     SET used_at = NOW()
     WHERE user_id = $1 AND used_at IS NULL`,
    [userId],
  );
  await pool.query(
    `INSERT INTO account_activations (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + ($3::bigint * INTERVAL '1 millisecond'))`,
    [userId, hashToken(token), ACTIVATION_TTL_MS],
  );
  const origin = (process.env.WHATSAPP_CONNECT_SITE_ORIGIN || process.env.SITE_ORIGIN || "https://www.deedyte.com").replace(/\/+$/, "");
  await sendEmail({
    to: email,
    subject: "Activate your DeeDyte account",
    html: activationEmail(fname, `${origin}/auth/activate?token=${token}`),
  });
}

export async function registerWhatsAppCustomer(
  token: string,
  input: { firstName: unknown; lastName: unknown; email?: unknown },
): Promise<RegisterResult> {
  const identity = await identityForFlowToken(token);
  if (!identity) return { ok: false, message: "This signup session has expired. Open Start Shopping again." };
  const result = await registerWhatsAppCustomerFromIdentity(identity, input);
  if (result.ok && result.userId) await rememberRegisteredCustomer(token, result.userId);
  return result;
}

export async function registerWhatsAppCustomerFromIdentity(
  identity: FlowIdentity,
  input: { firstName: unknown; lastName: unknown },
): Promise<RegisterResult> {
  const firstName = cleanName(input.firstName);
  const lastName = cleanName(input.lastName);
  const firstError = registrationNameError(firstName, "first");
  if (firstError) return { ok: false, message: firstError };
  const lastError = registrationNameError(lastName, "last");
  if (lastError) return { ok: false, message: lastError };

  const subscriber = subscriberFromWhatsApp(identity.phone);
  const bsuid = identity.bsuid.trim();
  const e164 = e164FromWhatsApp(identity.phone);
  if (!subscriber || !e164) {
    return { ok: false, message: "WhatsApp did not provide a phone number for this chat." };
  }

  const existing = await findCustomerByIdentity(identity);
  if ("id" in existing) {
    return { ok: true, userId: existing.id };
  }
  if (existing.reason === "ambiguous") {
    return { ok: false, message: "This WhatsApp identity matches more than one DeeDyte account. Contact support." };
  }

  const email = `phone.${subscriber}@deedyte.com`;
  const pool = await db();
  const client = await pool.connect();
  let userId = 0;
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`wa:${subscriber || bsuid}`]);

    const again = await client.query(
      `SELECT user_id FROM whatsapp_customer_identities
       WHERE ($1::text IS NOT NULL AND phone_subscriber = $1)
          OR ($2::text IS NOT NULL AND bsuid = $2)
       LIMIT 1`,
      [subscriber, bsuid || null],
    );
    if (again.rows[0]) {
      await client.query("COMMIT");
      return { ok: true, userId: String(again.rows[0].user_id) };
    }

    const phoneTaken = await client.query(
      `SELECT id FROM users
       WHERE phone = $1 OR whatsapp_number = $2 OR lower(email) = $3
       LIMIT 1`,
      [subscriber, e164, email],
    );
    if (phoneTaken.rows[0]) {
      await client.query("ROLLBACK");
      return { ok: false, message: "This WhatsApp number is already linked to a DeeDyte account." };
    }

    const password = await bcrypt.hash(subscriber, 10);
    const inserted = await client.query<{ id: number }>(
      `INSERT INTO users (
         role, fname, lname, email, phone, provider, password,
         isemailverified, isphoneverified, whatsapp_number, whatsapp_verified, whatsapp_verified_at, createdat
       )
       VALUES ('customer', $1, $2, $3, $4, 'whatsapp', $5, false, true, $6, true, NOW(), NOW())
       RETURNING id`,
      [firstName, lastName, email, subscriber, password, e164],
    );
    userId = Number(inserted.rows[0]?.id);
    if (!userId) throw new Error("Could not create the customer.");

    await client.query(
      `INSERT INTO whatsapp_customer_identities (user_id, phone_e164, phone_subscriber, bsuid)
       VALUES ($1, $2, $3, $4)`,
      [userId, e164, subscriber, bsuid || null],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code === "23505") return { ok: false, message: "That account already exists. Open Start Shopping again." };
    console.error(JSON.stringify({
      event: "whatsapp.register_failed",
      error: error instanceof Error ? error.message : "register failed",
    }));
    return { ok: false, message: "The account could not be created. Try again." };
  } finally {
    client.release();
  }

  await sendSignupCredentials(identity.phone || identity.bsuid, subscriber);
  return { ok: true, userId: String(userId) };
}

export async function activateWhatsAppAccount(rawToken: unknown): Promise<void> {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!token) throw new Error("This activation link is invalid or has expired.");

  const pool = await db();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ id: number; user_id: number }>(
      `SELECT id, user_id
       FROM account_activations
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [hashToken(token)],
    );
    const activation = rows[0];
    if (!activation) {
      await client.query("ROLLBACK");
      throw new Error("This activation link is invalid or has expired.");
    }
    await client.query(
      `UPDATE users
       SET isemailverified = true, isverified = true, updatedat = NOW()
       WHERE id = $1`,
      [activation.user_id],
    );
    await client.query(
      `UPDATE account_activations SET used_at = NOW() WHERE id = $1`,
      [activation.id],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
