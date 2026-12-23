import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { db } from "../config/database.js";
import { getJwtSecret } from "../middleware/auth.js";
import { formatPhoneNumber } from "../utils/phone.js";
import { siteOrigin } from "../whatsapp/orderLink.js";

export const MAGIC_LINK_TTL_MS = 2 * 60 * 1000;
export const WHATSAPP_MESSAGE_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const WHATSAPP_LOGIN_PURPOSE = "whatsapp_login";

export type MagicLinkRole = "customer" | "entrepreneur";

export type MagicLinkUser = {
  id: number;
  email: string | null;
  role: MagicLinkRole;
  fname: string;
  lname: string;
};

export type WhatsAppLoginClaims = {
  sub: string;
  purpose: string;
  jti: string;
  redirect: string;
  iat?: number;
  exp?: number;
};

export type MagicLinkStore = {
  findUserByWhatsAppId(waId: string): Promise<MagicLinkUser | null>;
  findUserById(userId: number): Promise<MagicLinkUser | null>;
  insert(input: { jti: string; userId: number; redirectUrl: string; expiresAt: Date }): Promise<void>;
  consume(jti: string, now: Date): Promise<{ userId: number; redirectUrl: string } | null>;
};

const BUYER_PREFIXES = [
  "/activities",
  "/wallet",
  "/checkouts",
  "/orders",
  "/disputes",
  "/user-profile",
  "/inbox",
  "/cart",
  "/store/cart",
  "/store/checkouts",
  "/store/orders",
  "/store/disputes",
  "/store/inbox",
];

const VENDOR_PREFIXES = ["/entrepreneur"];

const ALIASES: Record<string, string> = {
  "/orders": "/activities/orders",
  "/checkout": "/checkouts",
  "/vendor/dashboard": "/entrepreneur",
  "/vendor/orders": "/entrepreneur/orders",
};

export function magicLinkTtlMs(): number {
  const raw = Number(process.env.WHATSAPP_MAGIC_LINK_TTL_MS);
  return Number.isFinite(raw) && raw >= 30_000 && raw <= 15 * 60_000 ? raw : MAGIC_LINK_TTL_MS;
}

function pathAllowed(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function applyAlias(pathname: string): string {
  return ALIASES[pathname] ?? pathname;
}

/** Keep only DeeDyte site paths the signed-in role is allowed to open. */
export function safeMagicRedirect(raw: unknown, role: MagicLinkRole): string | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value.includes("\\") || value.includes("@")) return null;

  let pathname = "";
  let search = "";
  try {
    if (value.startsWith("/")) {
      if (value.startsWith("//")) return null;
      const parsed = new URL(value, "https://www.deedyte.com");
      pathname = parsed.pathname;
      search = parsed.search;
    } else {
      const parsed = new URL(value);
      const allowedOrigins = new Set([
        siteOrigin(),
        "https://www.deedyte.com",
        "https://deedyte.com",
      ]);
      if (!allowedOrigins.has(parsed.origin)) return null;
      pathname = parsed.pathname;
      search = parsed.search;
    }
  } catch {
    return null;
  }

  pathname = applyAlias(pathname.replace(/\/+$/, "") || "/");
  if (pathname.startsWith("/auth")) return null;

  const vendorPath = pathAllowed(pathname, VENDOR_PREFIXES);
  const buyerPath = pathAllowed(pathname, BUYER_PREFIXES);
  // The same account can buy and sell. WhatsApp links may open either shell.
  if (!vendorPath && !buyerPath && pathname !== "/wallet") return null;
  if (role !== "entrepreneur" && role !== "customer") return null;

  return `${pathname}${search}`;
}

/** Cookie/session shell for the page the WhatsApp link opens. */
export function magicLandingRole(redirect: string, fallback: MagicLinkRole): MagicLinkRole {
  const pathname = String(redirect || "").split("?")[0] || "/";
  if (pathname === "/entrepreneur" || pathname.startsWith("/entrepreneur/")) return "entrepreneur";
  if (pathname.startsWith("/")) return "customer";
  return fallback;
}

function normalizeRole(role: string | null | undefined): MagicLinkRole | null {
  if (role === "entrepreneur") return "entrepreneur";
  if (role === "customer") return "customer";
  return null;
}

function asUser(row: {
  id: number;
  email: string | null;
  role: string | null;
  fname: string | null;
  lname: string | null;
  accountstatus?: string | null;
} | undefined): MagicLinkUser | null {
  if (!row) return null;
  if (row.accountstatus && row.accountstatus !== "active") return null;
  const role = normalizeRole(row.role);
  if (!role) return null;
  return {
    id: Number(row.id),
    email: row.email,
    role,
    fname: row.fname || "",
    lname: row.lname || "",
  };
}

async function ensureTable(): Promise<void> {
  const pool = await db();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_login_jti (
      jti TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      redirect_url TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

export const databaseMagicLinkStore: MagicLinkStore = {
  async findUserByWhatsAppId(waId) {
    const raw = waId.trim();
    if (!raw) return null;
    const subscriber = formatPhoneNumber(raw);
    const pool = await db();
    const { rows } = await pool.query<{
      id: number;
      email: string | null;
      role: string | null;
      fname: string | null;
      lname: string | null;
      accountstatus: string | null;
    }>(
      `SELECT u.id, u.email, u.role, u.fname, u.lname, u.accountstatus
       FROM users u
       LEFT JOIN whatsapp_customer_identities i ON i.user_id = u.id
       WHERE ($1::text IS NOT NULL AND i.phone_subscriber = $1)
          OR ($2::text <> '' AND i.bsuid = $2)
          OR ($1::text IS NOT NULL AND CASE
                WHEN LEFT(regexp_replace(COALESCE(u.phone, ''), '\\D', '', 'g'), 3) = '234'
                  THEN SUBSTRING(regexp_replace(COALESCE(u.phone, ''), '\\D', '', 'g') FROM 4)
                ELSE LTRIM(regexp_replace(COALESCE(u.phone, ''), '\\D', '', 'g'), '0')
              END = $1)
       LIMIT 2`,
      [subscriber, raw],
    );
    if (rows.length !== 1) return null;
    return asUser(rows[0]);
  },

  async findUserById(userId) {
    const pool = await db();
    const { rows } = await pool.query<{
      id: number;
      email: string | null;
      role: string | null;
      fname: string | null;
      lname: string | null;
      accountstatus: string | null;
    }>(
      `SELECT id, email, role, fname, lname, accountstatus FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );
    return asUser(rows[0]);
  },

  async insert(input) {
    await ensureTable();
    const pool = await db();
    await pool.query(
      `INSERT INTO whatsapp_login_jti (jti, user_id, redirect_url, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [input.jti, input.userId, input.redirectUrl, input.expiresAt.toISOString()],
    );
  },

  async consume(jti, now) {
    await ensureTable();
    const pool = await db();
    const { rows } = await pool.query<{ user_id: number; redirect_url: string }>(
      `UPDATE whatsapp_login_jti
          SET used_at = COALESCE(used_at, $2)
        WHERE jti = $1
          AND expires_at > $2
        RETURNING user_id, redirect_url`,
      [jti, now.toISOString()],
    );
    const row = rows[0];
    if (!row) return null;
    return { userId: Number(row.user_id), redirectUrl: row.redirect_url };
  },
};

export function magicLoginUrl(token: string): string {
  return `${siteOrigin()}/auth/whatsapp?token=${encodeURIComponent(token)}`;
}

function signWhatsAppLoginJwt(userId: number, redirect: string, jti: string, ttlMs: number): string {
  const secret = getJwtSecret();
  if (!secret) throw new Error("JWT_SECRET is not set");
  return jwt.sign(
    {
      purpose: WHATSAPP_LOGIN_PURPOSE,
      redirect,
    },
    secret,
    {
      algorithm: "HS256",
      expiresIn: Math.max(1, Math.floor(ttlMs / 1000)),
      subject: String(userId),
      jwtid: jti,
    },
  );
}

export function readWhatsAppLoginJwt(token: string): WhatsAppLoginClaims | null {
  const secret = getJwtSecret();
  if (!secret) return null;
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (!decoded || typeof decoded !== "object") return null;
    const claims = decoded as jwt.JwtPayload;
    const sub = typeof claims.sub === "string" ? claims.sub : "";
    const purpose = typeof claims.purpose === "string" ? claims.purpose : "";
    const jti = typeof claims.jti === "string" ? claims.jti : "";
    const redirect = typeof claims.redirect === "string" ? claims.redirect : "";
    if (!sub || !jti || purpose !== WHATSAPP_LOGIN_PURPOSE) return null;
    return {
      sub,
      purpose,
      jti,
      redirect,
      ...(typeof claims.iat === "number" ? { iat: claims.iat } : {}),
      ...(typeof claims.exp === "number" ? { exp: claims.exp } : {}),
    };
  } catch {
    return null;
  }
}

export async function createMagicLink(
  input: { waId?: string; userId?: number; redirectUrl: string; ttlMs?: number },
  store: MagicLinkStore = databaseMagicLinkStore,
  now = Date.now(),
): Promise<{ ok: true; url: string; expiresAt: string; role: MagicLinkRole } | { ok: false; status: number; error: string }> {
  const user = input.userId
    ? await store.findUserById(input.userId)
    : await store.findUserByWhatsAppId(String(input.waId ?? ""));
  if (!user) return { ok: false, status: 404, error: "No DeeDyte account matches this WhatsApp ID." };

  const redirect = safeMagicRedirect(input.redirectUrl, user.role);
  if (!redirect) return { ok: false, status: 400, error: "That redirect destination is not allowed." };

  const ttlMs = Number.isFinite(input.ttlMs) && Number(input.ttlMs) > 0
    ? Number(input.ttlMs)
    : magicLinkTtlMs();
  const jti = randomBytes(16).toString("hex");
  const expiresAt = new Date(now + ttlMs);
  const token = signWhatsAppLoginJwt(user.id, redirect, jti, ttlMs);
  await store.insert({
    jti,
    userId: user.id,
    redirectUrl: redirect,
    expiresAt,
  });
  return { ok: true, url: magicLoginUrl(token), expiresAt: expiresAt.toISOString(), role: user.role };
}

export async function exchangeMagicLink(
  rawToken: unknown,
  store: MagicLinkStore = databaseMagicLinkStore,
  now = Date.now(),
): Promise<
  | { ok: true; token: string; role: MagicLinkRole; redirect: string; user: { id: number; email: string | null; role: MagicLinkRole } }
  | { ok: false; status: number; error: string }
> {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!token || token.split(".").length !== 3) {
    return { ok: false, status: 400, error: "This sign-in link is invalid." };
  }

  const claims = readWhatsAppLoginJwt(token);
  if (!claims) return { ok: false, status: 401, error: "This sign-in link is invalid, expired, or already used." };

  const userId = Number(claims.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    return { ok: false, status: 401, error: "This sign-in link is invalid, expired, or already used." };
  }

  const consumed = await store.consume(claims.jti, new Date(now));
  if (!consumed || consumed.userId !== userId) {
    return { ok: false, status: 401, error: "This sign-in link is invalid, expired, or already used." };
  }

  const user = await store.findUserById(userId);
  if (!user) return { ok: false, status: 401, error: "This sign-in link is invalid, expired, or already used." };

  const redirect = safeMagicRedirect(claims.redirect || consumed.redirectUrl, user.role);
  if (!redirect) return { ok: false, status: 400, error: "That redirect destination is not allowed." };

  return issueMagicSession(user, redirect);
}

function issueMagicSession(
  user: MagicLinkUser,
  redirect: string,
): { ok: true; token: string; role: MagicLinkRole; redirect: string; user: { id: number; email: string | null; role: MagicLinkRole } } | { ok: false; status: number; error: string } {
  const secret = getJwtSecret();
  if (!secret) return { ok: false, status: 500, error: "Server configuration error." };

  const session = jwt.sign(
    { id: user.id, email: user.email },
    secret,
    { algorithm: "HS256", expiresIn: "7d" },
  );
  return {
    ok: true,
    token: session,
    role: magicLandingRole(redirect, user.role),
    redirect,
    user: { id: user.id, email: user.email, role: user.role },
  };
}

/** Sign the buyer or vendor in when they open a WhatsApp order link. */
export async function exchangeOrderViewLink(
  rawToken: unknown,
  audience: unknown,
): Promise<
  | { ok: true; token: string; role: MagicLinkRole; redirect: string; user: { id: number; email: string | null; role: MagicLinkRole } }
  | { ok: false; status: number; error: string }
> {
  const { readOrderLinkToken } = await import("../whatsapp/orderLink.js");
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  const orderId = readOrderLinkToken(token);
  if (!orderId) return { ok: false, status: 401, error: "This order link is invalid or has expired." };

  const asVendor = String(audience ?? "").trim().toLowerCase() === "vendor";
  const pool = await db();
  const { rows } = await pool.query<{ customer_id: string | null; ownerid: number | null }>(
    `SELECT o.customer_id::text AS customer_id, shop.ownerid
     FROM orders o
     LEFT JOIN shops shop ON shop.id::text = o.shop_id
     WHERE o.id = $1
     LIMIT 1`,
    [orderId],
  );
  const userId = asVendor ? Number(rows[0]?.ownerid) : Number(rows[0]?.customer_id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return { ok: false, status: 404, error: "This order link is invalid or has expired." };
  }

  const user = await databaseMagicLinkStore.findUserById(userId);
  if (!user) return { ok: false, status: 401, error: "This sign-in link is invalid, expired, or already used." };

  const redirect = asVendor
    ? `/entrepreneur/orders/${orderId}`
    : `/activities/orders?t=${encodeURIComponent(token)}`;
  const safe = safeMagicRedirect(redirect, user.role);
  if (!safe) return { ok: false, status: 400, error: "That redirect destination is not allowed." };
  return issueMagicSession(user, safe);
}

/** Replace a DeeDyte website URL with a single-use WhatsApp login JWT URL when the user is known. */
export async function authenticatedWhatsAppUrl(waId: string, destination: string): Promise<string> {
  try {
    const created = await createMagicLink({
      waId,
      redirectUrl: destination,
      ttlMs: WHATSAPP_MESSAGE_LINK_TTL_MS,
    });
    return created.ok ? created.url : destination;
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.login_jwt_failed",
      error: error instanceof Error ? error.message : "login jwt failed",
    }));
    return destination;
  }
}

export async function authenticatedWhatsAppUrlForUser(userId: number, destination: string): Promise<string> {
  try {
    const created = await createMagicLink({
      userId,
      redirectUrl: destination,
      ttlMs: WHATSAPP_MESSAGE_LINK_TTL_MS,
    });
    return created.ok ? created.url : destination;
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.login_jwt_failed",
      error: error instanceof Error ? error.message : "login jwt failed",
    }));
    return destination;
  }
}
