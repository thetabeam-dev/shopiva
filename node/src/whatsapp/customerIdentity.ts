import { db } from "../config/database.js";
import { formatPhoneNumber } from "../utils/phone.js";
import type { LinkedCustomer } from "./data.js";
import { linkCustomer } from "./data.js";
import type { FlowIdentity } from "./flowSession.js";

export function e164FromWhatsApp(phone: string): string | null {
  const subscriber = formatPhoneNumber(phone);
  if (!subscriber || subscriber.length !== 10 || !/^[789]/.test(subscriber)) return null;
  return `+234${subscriber}`;
}

export function subscriberFromWhatsApp(phone: string): string | null {
  const subscriber = formatPhoneNumber(phone);
  if (!subscriber || subscriber.length !== 10 || !/^[789]/.test(subscriber)) return null;
  return subscriber;
}

export async function findCustomerByIdentity(identity: FlowIdentity): Promise<LinkedCustomer> {
  const subscriber = subscriberFromWhatsApp(identity.phone);
  const bsuid = identity.bsuid.trim();
  if (!subscriber && !bsuid) return { reason: "missing" };
  console.info(JSON.stringify({
    event: "whatsapp.identity_query",
    hasSubscriber: Boolean(subscriber),
    hasBsuid: Boolean(bsuid),
  }));

  const pool = await db();
  const { rows } = await pool.query<{ user_id: string }>(
    `SELECT user_id::text AS user_id
     FROM whatsapp_customer_identities
     WHERE ($1::text IS NOT NULL AND phone_subscriber = $1)
        OR ($2::text IS NOT NULL AND bsuid = $2)
     LIMIT 2`,
    [subscriber, bsuid || null],
  );
  if (rows.length > 1) return { reason: "ambiguous" };
  if (rows[0]?.user_id) return { id: rows[0].user_id };

  if (!subscriber) return { reason: "missing" };
  const linked = await linkCustomer(subscriber);
  if ("id" in linked) {
    await pool.query(
      `INSERT INTO whatsapp_customer_identities (user_id, phone_e164, phone_subscriber, bsuid)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET
         phone_e164 = COALESCE(whatsapp_customer_identities.phone_e164, EXCLUDED.phone_e164),
         phone_subscriber = COALESCE(whatsapp_customer_identities.phone_subscriber, EXCLUDED.phone_subscriber),
         bsuid = COALESCE(whatsapp_customer_identities.bsuid, EXCLUDED.bsuid),
         verified_at = NOW()`,
      [Number(linked.id), e164FromWhatsApp(identity.phone), subscriber, bsuid || null],
    );
  }
  return linked;
}
