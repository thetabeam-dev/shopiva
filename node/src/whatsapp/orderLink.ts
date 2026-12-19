import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { getJwtSecret } from "../middleware/auth.js";

const TOKEN_TTL_MS = 30 * 60 * 1000;
const WHATSAPP_VIEW_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const APP_STORE_URL = "https://apps.apple.com/app/id6792328397";
const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.thetabeam.shopiva";
const SITE_ORIGIN = "https://www.deedyte.com";

type OrderLinkPayload = { o: string; exp: number };

function linkSecret(): string {
  return process.env.WHATSAPP_FLOW_TOKEN_SECRET?.trim() || getJwtSecret();
}

function publicApiOrigin(): string {
  const candidates = [
    process.env.PUBLIC_API_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.WHATSAPP_FLOW_ENDPOINT_URL,
  ];
  for (const raw of candidates) {
    const value = raw?.trim().replace(/\/$/, "") ?? "";
    if (!value.startsWith("https://")) continue;
    try {
      return new URL(value).origin;
    } catch {
      continue;
    }
  }
  return "https://shopiva-1.onrender.com";
}

function encode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function appStoreUrl(): string {
  return process.env.APP_STORE_URL?.trim() || APP_STORE_URL;
}

export function playStoreUrl(): string {
  return process.env.PLAY_STORE_URL?.trim() || PLAY_STORE_URL;
}

export function siteOrigin(): string {
  const raw = process.env.SITE_URL?.trim() || process.env.WHATSAPP_CONNECT_SITE_ORIGIN?.trim() || SITE_ORIGIN;
  try {
    return new URL(raw).origin;
  } catch {
    return SITE_ORIGIN;
  }
}

export function createOrderLinkToken(orderId: string, now = Date.now(), ttlMs = TOKEN_TTL_MS): string | null {
  if (!/^\d+$/.test(orderId) || orderId === "0") return null;
  const secret = linkSecret();
  if (!secret) return null;
  const payload = encode(JSON.stringify({ o: orderId, exp: now + ttlMs } satisfies OrderLinkPayload));
  return `${payload}.${sign(payload, secret)}`;
}

export function readOrderLinkToken(token: string, now = Date.now()): string | null {
  const secret = linkSecret();
  if (!secret) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload, secret);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as OrderLinkPayload;
    if (!parsed || typeof parsed.o !== "string" || !/^\d+$/.test(parsed.o) || parsed.o === "0") return null;
    if (!Number.isFinite(parsed.exp) || parsed.exp < now) return null;
    return parsed.o;
  } catch {
    return null;
  }
}

export function orderActivitiesUrl(token: string): string {
  return `${siteOrigin()}/activities/orders?t=${encodeURIComponent(token)}`;
}

export function orderSmartLink(orderId: string): string {
  const token = createOrderLinkToken(orderId);
  if (!token) return `${siteOrigin()}/activities/orders`;
  return orderActivitiesUrl(token);
}

/** WhatsApp View order link. Opening it signs the matching buyer or vendor in. */
export function orderWhatsAppViewUrl(orderId: string, audience: "buyer" | "vendor" = "buyer"): string {
  const token = createOrderLinkToken(orderId, Date.now(), WHATSAPP_VIEW_TTL_MS);
  if (!token) {
    return audience === "vendor"
      ? `${siteOrigin()}/entrepreneur/orders/${encodeURIComponent(orderId)}`
      : `${siteOrigin()}/activities/orders`;
  }
  const url = `${siteOrigin()}/auth/whatsapp/order?t=${encodeURIComponent(token)}`;
  return audience === "vendor" ? `${url}&as=vendor` : url;
}

/** App link for a paid order. Vendors open the full order in the DeeDyte app. */
export function orderAppLink(orderId: string, audience: "buyer" | "vendor" = "buyer"): string {
  const token = createOrderLinkToken(orderId);
  if (!token) return `${siteOrigin()}/download`;
  const url = `${siteOrigin()}/order/${encodeURIComponent(token)}`;
  return audience === "vendor" ? `${url}?as=vendor` : url;
}

export function detectStorePlatform(userAgent: string): "ios" | "android" | "other" {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Android/i.test(userAgent)) return "android";
  return "other";
}

function playStoreWithReferrer(pageUrl: string): string {
  const store = playStoreUrl();
  const referrer = `deeplink=${encodeURIComponent(pageUrl)}`;
  return store.includes("?") ? `${store}&referrer=${encodeURIComponent(referrer)}` : `${store}?referrer=${encodeURIComponent(referrer)}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function smartLinkPage(token: string, platform: "ios" | "android" | "other"): string {
  const appLink = `${siteOrigin()}/order/${encodeURIComponent(token)}`;
  const iosStore = appStoreUrl();
  const androidStore = playStoreWithReferrer(appLink);
  const fallback = platform === "ios" ? iosStore : platform === "android" ? androidStore : `${siteOrigin()}/download`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Open order in DeeDyte</title>
  <style>
    body { font-family: sans-serif; margin: 0; background: #f4f5f7; color: #111; }
    main { max-width: 420px; margin: 48px auto; padding: 24px; background: #fff; border-radius: 16px; text-align: center; }
    a { color: #00926e; font-weight: 700; }
  </style>
</head>
<body>
  <main>
    <h1>Open this order in DeeDyte</h1>
    <p>If the app is installed, it should open this order. Otherwise you will be sent to the store.</p>
    <p><a href="${escapeHtml(appLink)}">Open DeeDyte</a></p>
    <p><a href="${escapeHtml(iosStore)}">App Store</a> · <a href="${escapeHtml(androidStore)}">Google Play</a></p>
  </main>
  <script>
    (function () {
      var appLink = ${JSON.stringify(appLink)};
      var fallback = ${JSON.stringify(fallback)};
      var started = Date.now();
      window.location.href = appLink;
      setTimeout(function () {
        if (Date.now() - started < 2500) window.location.href = fallback;
      }, 1400);
    })();
  </script>
</body>
</html>`;
}

export function WhatsAppOrderLinkController(req: Request, res: Response): void {
  const token = String(req.params.token ?? "").trim();
  const orderId = readOrderLinkToken(token);
  if (!orderId) {
    res.status(404).type("html").send("<!doctype html><title>Link expired</title><p>This order link is invalid or has expired. Open the order again from WhatsApp.</p>");
    return;
  }
  res.redirect(302, orderActivitiesUrl(token));
}

export function WhatsAppOrderLinkResolveController(req: Request, res: Response): void {
  const token = String(req.params.token ?? "").trim();
  const orderId = readOrderLinkToken(token);
  if (!orderId) {
    res.status(404).json({ ok: false, error: "This order link is invalid or has expired." });
    return;
  }
  res.status(200).json({ ok: true, orderId });
}
