import crypto from "crypto";
import { db } from "../config/database.js";

const TICKET_TTL_MS = 5 * 60 * 1000;

export type SafeWhatsAppErrorCode =
  | "INVALID_TICKET"
  | "EXPIRED_TICKET"
  | "TICKET_USED"
  | "MISSING_CODE"
  | "EXCHANGE_FAILED"
  | "UNAUTHORIZED"
  | "NOT_CONFIGURED"
  | "DUPLICATE_SUBMISSION"
  | "UNKNOWN";

export class WhatsAppConnectError extends Error {
  code: SafeWhatsAppErrorCode;
  status: number;

  constructor(code: SafeWhatsAppErrorCode, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function encryptionKey(): Buffer {
  const raw = process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim();
  if (raw && /^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  const fallback = (process.env.JWT_SECRET ?? "deedyte-whatsapp").trim();
  return crypto.createHash("sha256").update(`${fallback}:whatsapp-token`).digest();
}

export function encryptAccessToken(token: string): {
  ciphertext: string;
  iv: string;
  tag: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
  };
}

export function decryptAccessToken(ciphertext: string, iv: string, tag: string): string {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

function graphVersion(): string {
  return (
    process.env.WHATSAPP_API_VERSION?.trim() ||
    process.env.META_GRAPH_API_VERSION?.trim() ||
    "v22.0"
  );
}

function metaAppCredentials(): { appId: string; appSecret: string } {
  const appId =
    process.env.META_APP_ID?.trim() ||
    process.env.WHATSAPP_APP_ID?.trim() ||
    "";
  const appSecret =
    process.env.META_APP_SECRET?.trim() ||
    process.env.WHATSAPP_APP_SECRET?.trim() ||
    "";
  return { appId, appSecret };
}

export async function createConnectTicket(vendorId: number): Promise<{
  ticket: string;
  expiresAt: string;
}> {
  const pool = await db();
  const ticket = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TICKET_TTL_MS);

  await pool.query(
    `INSERT INTO whatsapp_connect_tickets (ticket, vendor_id, expires_at)
     VALUES ($1, $2, $3)`,
    [ticket, vendorId, expiresAt.toISOString()],
  );

  return { ticket, expiresAt: expiresAt.toISOString() };
}

export async function validateConnectTicket(ticket: string): Promise<{
  ticketId: number;
  vendorId: number;
  expiresAt: string;
  vendorDisplayName: string | null;
}> {
  if (!ticket?.trim()) {
    throw new WhatsAppConnectError(
      "INVALID_TICKET",
      "This connection link is invalid.",
      400,
    );
  }

  const pool = await db();
  const { rows } = await pool.query(
    `SELECT t.id, t.vendor_id, t.expires_at, t.used_at,
            u.fname, u.lname, u.email
     FROM whatsapp_connect_tickets t
     INNER JOIN users u ON u.id = t.vendor_id
     WHERE t.ticket = $1
     LIMIT 1`,
    [ticket.trim()],
  );

  const row = rows[0];
  if (!row) {
    throw new WhatsAppConnectError(
      "INVALID_TICKET",
      "This connection link is invalid.",
      404,
    );
  }
  if (row.used_at) {
    throw new WhatsAppConnectError(
      "TICKET_USED",
      "This connection link was already used.",
      409,
    );
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw new WhatsAppConnectError(
      "EXPIRED_TICKET",
      "This connection link has expired.",
      410,
    );
  }

  const name = [row.fname, row.lname].filter(Boolean).join(" ").trim();
  return {
    ticketId: Number(row.id),
    vendorId: Number(row.vendor_id),
    expiresAt: new Date(row.expires_at).toISOString(),
    vendorDisplayName: name || row.email || null,
  };
}

async function exchangeAuthorizationCode(code: string): Promise<string> {
  const { appId, appSecret } = metaAppCredentials();
  if (!appId || !appSecret) {
    console.error(
      "WhatsApp Embedded Signup: set META_APP_ID and META_APP_SECRET in node/.env (App Secret stays on the server only).",
    );
    throw new WhatsAppConnectError(
      "NOT_CONFIGURED",
      "WhatsApp Business connection is not configured on the server.",
      503,
    );
  }

  const url = new URL(`https://graph.facebook.com/${graphVersion()}/oauth/access_token`);
  url.searchParams.set("client_id", appId);
  url.searchParams.set("client_secret", appSecret);
  url.searchParams.set("code", code);

  const response = await fetch(url.toString(), { method: "GET" });
  const payload = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    error?: { message?: string };
  };

  if (!response.ok || !payload.access_token) {
    throw new WhatsAppConnectError(
      "EXCHANGE_FAILED",
      "WhatsApp authorization could not be completed.",
      502,
    );
  }

  return payload.access_token;
}

async function markTicketUsed(ticketId: number): Promise<void> {
  const pool = await db();
  await pool.query(
    `UPDATE whatsapp_connect_tickets
     SET used_at = NOW()
     WHERE id = $1 AND used_at IS NULL`,
    [ticketId],
  );
}

export async function completeEmbeddedSignup(input: {
  ticket: string;
  code: string;
  wabaId?: string;
  phoneNumberId?: string;
  businessId?: string;
  event?: string;
}): Promise<{
  connectionId: string;
  status: "connected" | "pending";
  businessName: string | null;
  phoneNumber: string | null;
  wabaId: string | null;
}> {
  if (!input.code?.trim()) {
    throw new WhatsAppConnectError(
      "MISSING_CODE",
      "Authorization code is missing.",
      400,
    );
  }

  const validated = await validateConnectTicket(input.ticket);
  const accessToken = await exchangeAuthorizationCode(input.code.trim());
  const encrypted = encryptAccessToken(accessToken);
  const pool = await db();

  const { rows } = await pool.query(
    `INSERT INTO whatsapp_vendor_connections (
       vendor_id, waba_id, phone_number_id, business_id,
       access_token_encrypted, access_token_iv, access_token_tag,
       status, connected_at, last_event, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'connected', NOW(), $8, NOW())
     ON CONFLICT (vendor_id) DO UPDATE SET
       waba_id = COALESCE(EXCLUDED.waba_id, whatsapp_vendor_connections.waba_id),
       phone_number_id = COALESCE(EXCLUDED.phone_number_id, whatsapp_vendor_connections.phone_number_id),
       business_id = COALESCE(EXCLUDED.business_id, whatsapp_vendor_connections.business_id),
       access_token_encrypted = EXCLUDED.access_token_encrypted,
       access_token_iv = EXCLUDED.access_token_iv,
       access_token_tag = EXCLUDED.access_token_tag,
       status = 'connected',
       connected_at = NOW(),
       disconnected_at = NULL,
       last_event = EXCLUDED.last_event,
       updated_at = NOW()
     RETURNING id, waba_id, business_name, phone_number, status`,
    [
      validated.vendorId,
      input.wabaId || null,
      input.phoneNumberId || null,
      input.businessId || null,
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.tag,
      input.event || null,
    ],
  );

  await markTicketUsed(validated.ticketId);

  const row = rows[0];
  return {
    connectionId: String(row.id),
    status: row.status === "pending" ? "pending" : "connected",
    businessName: row.business_name ?? null,
    phoneNumber: row.phone_number ?? null,
    wabaId: row.waba_id ?? input.wabaId ?? null,
  };
}

export async function getConnectionStatus(params: {
  vendorId?: number;
  ticket?: string;
  connectionId?: string;
}): Promise<{
  ok: boolean;
  status: "connected" | "pending" | "disconnected" | "unknown" | "failed";
  businessName: string | null;
  phoneNumber: string | null;
  wabaId: string | null;
  connectedAt: string | null;
  connectionId?: string;
}> {
  const pool = await db();
  let vendorId = params.vendorId;

  if (!vendorId && params.ticket) {
    try {
      const validated = await validateConnectTicket(params.ticket);
      vendorId = validated.vendorId;
    } catch (error) {
      // Used tickets are still valid for status lookups right after signup.
      if (
        error instanceof WhatsAppConnectError &&
        error.code === "TICKET_USED"
      ) {
        const { rows } = await pool.query(
          `SELECT vendor_id FROM whatsapp_connect_tickets WHERE ticket = $1 LIMIT 1`,
          [params.ticket.trim()],
        );
        vendorId = rows[0] ? Number(rows[0].vendor_id) : undefined;
      } else {
        throw error;
      }
    }
  }

  if (params.connectionId && !vendorId) {
    const { rows } = await pool.query(
      `SELECT vendor_id FROM whatsapp_vendor_connections WHERE id = $1 LIMIT 1`,
      [params.connectionId],
    );
    vendorId = rows[0] ? Number(rows[0].vendor_id) : undefined;
  }

  if (!vendorId) {
    return {
      ok: true,
      status: "disconnected",
      businessName: null,
      phoneNumber: null,
      wabaId: null,
      connectedAt: null,
    };
  }

  const { rows } = await pool.query(
    `SELECT id, status, business_name, phone_number, waba_id, connected_at
     FROM whatsapp_vendor_connections
     WHERE vendor_id = $1
     LIMIT 1`,
    [vendorId],
  );

  const row = rows[0];
  if (!row || row.status === "disconnected") {
    return {
      ok: true,
      status: "disconnected",
      businessName: null,
      phoneNumber: null,
      wabaId: null,
      connectedAt: null,
    };
  }

  return {
    ok: true,
    status: row.status,
    businessName: row.business_name ?? null,
    phoneNumber: row.phone_number ?? null,
    wabaId: row.waba_id ?? null,
    connectedAt: row.connected_at
      ? new Date(row.connected_at).toISOString()
      : null,
    connectionId: String(row.id),
  };
}

export async function disconnectVendorWhatsApp(vendorId: number): Promise<void> {
  const pool = await db();
  await pool.query(
    `UPDATE whatsapp_vendor_connections
     SET status = 'disconnected',
         disconnected_at = NOW(),
         access_token_encrypted = NULL,
         access_token_iv = NULL,
         access_token_tag = NULL,
         updated_at = NOW()
     WHERE vendor_id = $1`,
    [vendorId],
  );
}
