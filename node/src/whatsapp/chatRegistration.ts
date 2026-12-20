import { db } from "../config/database.js";
import { e164FromWhatsApp, subscriberFromWhatsApp } from "./customerIdentity.js";

export const FIRST_NAME_PROMPT = "Welcome to DeeDyte! Let's get your account set up. What's your first name?";
export const LAST_NAME_PROMPT = "Thanks! What's your last name?";

export type ChatRegistrationStep = "first_name" | "last_name";

export type ChatRegistration = {
  phone: string;
  bsuid: string;
  firstName: string;
  step: ChatRegistrationStep;
};

export function cleanRegistrationName(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function registrationNameError(value: unknown, label: "first" | "last"): string | null {
  const name = cleanRegistrationName(value);
  if (!name) return label === "first" ? "Please enter your first name." : "Please enter your last name.";
  if (name.length > 100) return label === "first" ? "Enter a shorter first name." : "Enter a shorter last name.";
  return null;
}

export function chatRegistrationKey(phone: string, bsuid = ""): string {
  return e164FromWhatsApp(phone) || phone.trim() || bsuid.trim();
}

export async function readChatRegistration(phone: string, bsuid = ""): Promise<ChatRegistration | null> {
  const key = chatRegistrationKey(phone, bsuid);
  if (!key) return null;
  try {
    const pool = await db();
    const { rows } = await pool.query<{
      phone_e164: string;
      bsuid: string | null;
      first_name: string | null;
      step: ChatRegistrationStep;
    }>(
      `SELECT phone_e164, bsuid, first_name, step
       FROM whatsapp_chat_registrations
       WHERE phone_e164 = $1
          OR ($2::text IS NOT NULL AND phone_subscriber = $2)
       LIMIT 1`,
      [key, subscriberFromWhatsApp(phone)],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      phone: row.phone_e164,
      bsuid: row.bsuid ?? "",
      firstName: row.first_name ?? "",
      step: row.step === "last_name" ? "last_name" : "first_name",
    };
  } catch (error) {
    console.info(JSON.stringify({
      event: "whatsapp.chat_registration_read_failed",
      error: error instanceof Error ? error.message : "read failed",
    }));
    return null;
  }
}

export async function saveChatRegistration(record: ChatRegistration): Promise<void> {
  const key = chatRegistrationKey(record.phone, record.bsuid);
  if (!key) return;
  const pool = await db();
  await pool.query(
    `INSERT INTO whatsapp_chat_registrations (phone_e164, phone_subscriber, bsuid, first_name, step, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (phone_e164) DO UPDATE SET
       phone_subscriber = COALESCE(EXCLUDED.phone_subscriber, whatsapp_chat_registrations.phone_subscriber),
       bsuid = COALESCE(EXCLUDED.bsuid, whatsapp_chat_registrations.bsuid),
       first_name = EXCLUDED.first_name,
       step = EXCLUDED.step,
       updated_at = NOW()`,
    [key, subscriberFromWhatsApp(record.phone), record.bsuid.trim() || null, record.firstName || null, record.step],
  );
}

export async function clearChatRegistration(phone: string, bsuid = ""): Promise<void> {
  const key = chatRegistrationKey(phone, bsuid);
  if (!key) return;
  try {
    const pool = await db();
    await pool.query(
      `DELETE FROM whatsapp_chat_registrations
       WHERE phone_e164 = $1
          OR ($2::text IS NOT NULL AND phone_subscriber = $2)`,
      [key, subscriberFromWhatsApp(phone)],
    );
  } catch (error) {
    console.info(JSON.stringify({
      event: "whatsapp.chat_registration_clear_failed",
      error: error instanceof Error ? error.message : "clear failed",
    }));
  }
}
