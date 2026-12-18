import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { db } from "../config/database.js";
import { sendWhatsAppMessage } from "./client.js";

const LINK_ID = /^[a-f0-9]{32}$/;

async function ensureTable(): Promise<void> {
  const pool = await db();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_checkout_links (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expired_at TIMESTAMPTZ
    )
  `);
  await pool.query(`ALTER TABLE whatsapp_checkout_links ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await pool.query(`ALTER TABLE whatsapp_checkout_links ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ`);
}

function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function isCheckoutLinkCode(id: string): boolean {
  return LINK_ID.test(id);
}

export async function issueCheckoutLink(phone: string): Promise<string> {
  const id = randomBytes(16).toString("hex");
  await ensureTable();
  const pool = await db();
  await pool.query(
    `INSERT INTO whatsapp_checkout_links (id, phone) VALUES ($1, $2)`,
    [id, phoneDigits(phone)],
  );
  return id;
}

export async function checkoutLinkExpired(id: string): Promise<boolean> {
  if (!LINK_ID.test(id)) return true;
  await ensureTable();
  const pool = await db();
  const { rows } = await pool.query<{ expired_at: Date | null }>(
    `SELECT expired_at FROM whatsapp_checkout_links WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  return !row || row.expired_at != null;
}

export async function consumeCheckoutLink(id: string): Promise<"used" | "already" | "missing"> {
  if (!LINK_ID.test(id)) return "missing";
  await ensureTable();
  const pool = await db();
  const { rows } = await pool.query<{ phone: string }>(
    `UPDATE whatsapp_checkout_links
        SET expired_at = NOW()
      WHERE id = $1 AND expired_at IS NULL
      RETURNING phone`,
    [id],
  );
  const row = rows[0];
  if (row) {
    if (row.phone) {
      try {
        await sendWhatsAppMessage(row.phone, {
          kind: "text",
          body: "This checkout link has been used and is now expired.",
        });
      } catch (error) {
        console.error(JSON.stringify({
          event: "whatsapp.checkout_link_notice_failed",
          error: error instanceof Error ? error.message : "send failed",
        }));
      }
    }
    return "used";
  }
  const existing = await pool.query(`SELECT id FROM whatsapp_checkout_links WHERE id = $1`, [id]);
  return existing.rowCount ? "already" : "missing";
}

export async function WhatsAppCheckoutLinkStatusController(request: Request, response: Response): Promise<void> {
  try {
    const expired = await checkoutLinkExpired(String(request.params.id ?? ""));
    response.status(expired ? 410 : 200).json({ ok: !expired, expired });
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.checkout_link_status_failed",
      error: error instanceof Error ? error.message : "status failed",
    }));
    response.status(503).json({ ok: false, expired: false });
  }
}

export async function WhatsAppCheckoutLinkConsumeController(request: Request, response: Response): Promise<void> {
  try {
    const result = await consumeCheckoutLink(String(request.params.id ?? ""));
    if (result === "missing") {
      response.status(404).json({ ok: false, expired: true });
      return;
    }
    response.status(200).json({ ok: true, expired: true, already: result === "already" });
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.checkout_link_consume_failed",
      error: error instanceof Error ? error.message : "consume failed",
    }));
    response.status(503).json({ ok: false });
  }
}
