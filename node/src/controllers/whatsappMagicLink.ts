import type { Request, Response } from "express";
import { getJwtSecret } from "../middleware/auth.js";
import { createMagicLink, exchangeMagicLink, exchangeOrderViewLink } from "../services/whatsappMagicLink.js";

const WINDOW_MS = 10 * 60 * 1000;
const GENERATE_MAX = 10;
const EXCHANGE_MAX = 20;
const hits = new Map<string, number[]>();

function clientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0]!.trim();
  return req.ip || req.socket.remoteAddress || "unknown";
}

export function magicLinkRateLimited(key: string, max: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

export function resetMagicLinkRateLimit(): void {
  hits.clear();
}

function generateSecret(): string {
  return process.env.WHATSAPP_MAGIC_LINK_SECRET?.trim() || getJwtSecret();
}

function presentedSecret(req: Request): string {
  const header = req.headers["x-whatsapp-magic-secret"];
  if (typeof header === "string" && header.trim()) return header.trim();
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

export async function GenerateWhatsAppMagicLinkController(req: Request, res: Response): Promise<void> {
  const ip = clientIp(req);
  if (magicLinkRateLimited(`generate:${ip}`, GENERATE_MAX)) {
    res.status(429).json({ ok: false, error: "Too many sign-in links. Try again later." });
    return;
  }
  const expected = generateSecret();
  if (!expected || presentedSecret(req) !== expected) {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }
  const waId = typeof req.body?.wa_id === "string" ? req.body.wa_id.trim() : "";
  const redirectUrl = typeof req.body?.redirect_url === "string" ? req.body.redirect_url.trim() : "";
  if (!waId || !redirectUrl) {
    res.status(400).json({ ok: false, error: "wa_id and redirect_url are required." });
    return;
  }
  try {
    const created = await createMagicLink({ waId, redirectUrl });
    if (!created.ok) {
      res.status(created.status).json({ ok: false, error: created.error });
      return;
    }
    res.status(200).json({
      ok: true,
      url: created.url,
      expires_at: created.expiresAt,
      role: created.role,
    });
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.magic_link_generate_failed",
      error: error instanceof Error ? error.message : "generate failed",
    }));
    res.status(500).json({ ok: false, error: "The sign-in link could not be created." });
  }
}

export async function ExchangeWhatsAppMagicLinkController(req: Request, res: Response): Promise<void> {
  const ip = clientIp(req);
  if (magicLinkRateLimited(`exchange:${ip}`, EXCHANGE_MAX)) {
    res.status(429).json({ ok: false, error: "Too many sign-in attempts. Try again later." });
    return;
  }
  try {
    const exchanged = await exchangeMagicLink(req.body?.token);
    if (!exchanged.ok) {
      res.status(exchanged.status).json({ ok: false, error: exchanged.error });
      return;
    }
    res.status(200).json({
      ok: true,
      token: exchanged.token,
      role: exchanged.role,
      redirect: exchanged.redirect,
      user: exchanged.user,
    });
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.magic_link_exchange_failed",
      error: error instanceof Error ? error.message : "exchange failed",
    }));
    res.status(500).json({ ok: false, error: "This sign-in link could not be used." });
  }
}

export async function ExchangeWhatsAppOrderViewController(req: Request, res: Response): Promise<void> {
  const ip = clientIp(req);
  if (magicLinkRateLimited(`order-exchange:${ip}`, EXCHANGE_MAX)) {
    res.status(429).json({ ok: false, error: "Too many sign-in attempts. Try again later." });
    return;
  }
  try {
    const exchanged = await exchangeOrderViewLink(req.body?.token, req.body?.as);
    if (!exchanged.ok) {
      res.status(exchanged.status).json({ ok: false, error: exchanged.error });
      return;
    }
    res.status(200).json({
      ok: true,
      token: exchanged.token,
      role: exchanged.role,
      redirect: exchanged.redirect,
      user: exchanged.user,
    });
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.order_view_exchange_failed",
      error: error instanceof Error ? error.message : "exchange failed",
    }));
    res.status(500).json({ ok: false, error: "This order link could not be used." });
  }
}
