import { db } from "../config/database.js";
import { splitDisplayName } from "./checkoutPrefill.js";
import { normalizeInternationalPhone, type NormalizedPhone } from "../utils/internationalPhone.js";

export async function rememberWhatsAppProfile(phoneRaw: string, profileName: string): Promise<void> {
  const name = profileName.trim();
  const phone = normalizeInternationalPhone(phoneRaw);
  if (!name || !phone) return;
  try {
    const pool = await db();
    await pool.query(
      `INSERT INTO whatsapp_profiles (phone_e164, phone_subscriber, profile_name, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (phone_e164) DO UPDATE SET
         phone_subscriber = COALESCE(EXCLUDED.phone_subscriber, whatsapp_profiles.phone_subscriber),
         profile_name = EXCLUDED.profile_name,
         updated_at = NOW()`,
      [phone.e164, phone.subscriber, name],
    );
  } catch (error) {
    console.info(JSON.stringify({
      event: "whatsapp.profile_save_failed",
      error: error instanceof Error ? error.message : "profile save failed",
    }));
  }
}

export function namesFromWhatsAppProfile(profileName: string): { fname: string; lname: string } | null {
  const split = splitDisplayName(profileName);
  if (!split.fname) return null;
  return { fname: split.fname, lname: split.lname || split.fname };
}

export async function readWhatsAppProfileName(phone: NormalizedPhone): Promise<string | null> {
  try {
    const pool = await db();
    const { rows } = await pool.query<{ profile_name: string }>(
      `SELECT profile_name
       FROM whatsapp_profiles
       WHERE phone_e164 = $1
          OR ($2::text IS NOT NULL AND phone_subscriber = $2)
       LIMIT 1`,
      [phone.e164, phone.subscriber],
    );
    const name = rows[0]?.profile_name?.trim();
    if (name) return name;
  } catch {
    // Fall through to any name already stored on a matching user row.
  }
  try {
    const pool = await db();
    const { rows } = await pool.query<{ fname: string | null; lname: string | null }>(
      `SELECT fname, lname
       FROM users
       WHERE whatsapp_number = $1
          OR ($2::text IS NOT NULL AND phone = $2)
       LIMIT 1`,
      [phone.e164, phone.subscriber],
    );
    const combined = [rows[0]?.fname, rows[0]?.lname].map((part) => String(part ?? "").trim()).filter(Boolean).join(" ");
    return combined || null;
  } catch {
    return null;
  }
}

export async function resolveWhatsAppSignupNames(phone: NormalizedPhone): Promise<{ fname: string; lname: string } | null> {
  const profileName = await readWhatsAppProfileName(phone);
  return profileName ? namesFromWhatsAppProfile(profileName) : null;
}

export async function applyWhatsAppProfileName(userId: number, phone: NormalizedPhone): Promise<{ fname: string; lname: string } | null> {
  const split = await resolveWhatsAppSignupNames(phone);
  if (!split) return null;
  try {
    const pool = await db();
    await pool.query(
      `UPDATE users
       SET fname = $2,
           lname = $3,
           updatedat = NOW()
       WHERE id = $1`,
      [userId, split.fname, split.lname],
    );
  } catch (error) {
    console.info(JSON.stringify({
      event: "whatsapp.profile_apply_failed",
      error: error instanceof Error ? error.message : "profile apply failed",
    }));
    return null;
  }
  return split;
}
