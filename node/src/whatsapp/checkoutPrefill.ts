import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { db } from "../config/database.js";
import { getJwtSecret } from "../middleware/auth.js";
import { findCustomerByIdentity, e164FromWhatsApp } from "./customerIdentity.js";

const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

export type CheckoutBuyer = {
  fname: string;
  lname: string;
  email: string;
  phone: string;
};

type CheckoutPrefillPayload = CheckoutBuyer & { exp: number };

function linkSecret(): string {
  return process.env.WHATSAPP_FLOW_TOKEN_SECRET?.trim() || getJwtSecret();
}

function encode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function splitDisplayName(name: string): { fname: string; lname: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return { fname: parts[0] ?? "", lname: parts.slice(1).join(" ") };
}

export function createCheckoutPrefillToken(buyer: CheckoutBuyer, now = Date.now()): string | null {
  const secret = linkSecret();
  if (!secret) return null;
  const payload = encode(JSON.stringify({
    fname: clean(buyer.fname),
    lname: clean(buyer.lname),
    email: clean(buyer.email),
    phone: clean(buyer.phone),
    exp: now + TOKEN_TTL_MS,
  } satisfies CheckoutPrefillPayload));
  return `${payload}.${sign(payload, secret)}`;
}

export function readCheckoutPrefillToken(token: string, now = Date.now()): CheckoutBuyer | null {
  const secret = linkSecret();
  if (!secret) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload, secret);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as CheckoutPrefillPayload;
    if (!parsed || !Number.isFinite(parsed.exp) || parsed.exp < now) return null;
    return {
      fname: clean(parsed.fname),
      lname: clean(parsed.lname),
      email: clean(parsed.email),
      phone: clean(parsed.phone),
    };
  } catch {
    return null;
  }
}

function withWhatsAppCheckoutSource(url: string): string {
  if (/[?&]src=wa(?:&|$)/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}src=wa`;
}

export function checkoutUrlWithBuyer(url: string, buyer: CheckoutBuyer, linkId = ""): string {
  const marked = withWhatsAppCheckoutSource(url);
  const token = createCheckoutPrefillToken(buyer);
  const withBuyer = token ? `${marked}&wa=${encodeURIComponent(token)}` : marked;
  if (!/^[a-f0-9]{32}$/.test(linkId)) return withBuyer;
  return `${withBuyer}&cid=${linkId}`;
}

async function customerProfile(customerId: string): Promise<CheckoutBuyer | null> {
  const id = Number(customerId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const pool = await db();
  const { rows } = await pool.query<{
    fname: string | null;
    lname: string | null;
    email: string | null;
    phone: string | null;
  }>(
    `SELECT fname, lname, email, phone FROM users WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    fname: clean(row.fname),
    lname: clean(row.lname),
    email: clean(row.email),
    phone: clean(row.phone),
  };
}

export async function buyerFromWhatsApp(input: {
  phone: string;
  bsuid?: string;
  profileName?: string;
}): Promise<CheckoutBuyer> {
  const whatsappPhone = e164FromWhatsApp(input.phone) || clean(input.phone);
  const profile = splitDisplayName(input.profileName ?? "");
  const fallback: CheckoutBuyer = {
    fname: profile.fname,
    lname: profile.lname,
    email: "",
    phone: whatsappPhone,
  };
  try {
    const linked = await findCustomerByIdentity({ phone: input.phone, bsuid: input.bsuid ?? "" });
    if (!("id" in linked)) return fallback;
    const profileRow = await customerProfile(linked.id);
    if (!profileRow) return fallback;
    return {
      fname: profileRow.fname || fallback.fname,
      lname: profileRow.lname || fallback.lname,
      email: profileRow.email,
      phone: profileRow.phone || fallback.phone,
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.checkout_prefill_failed",
      error: error instanceof Error ? error.message : "buyer lookup failed",
    }));
    return fallback;
  }
}

export async function WhatsAppCheckoutPrefillController(request: Request, response: Response): Promise<void> {
  const buyer = readCheckoutPrefillToken(String(request.params.token ?? ""));
  if (!buyer) {
    response.status(404).json({ ok: false });
    return;
  }
  response.status(200).json({ ok: true, ...buyer });
}
