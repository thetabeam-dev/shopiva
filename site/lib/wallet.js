"use client";

/**
 * Wallet API + helpers
 *
 * Mirrors `deedyte/src/api/user.js` (wallet + wallet PIN) and the payout
 * endpoints of `deedyte/src/api/shop.js`, so the site talks to the same Node
 * routes as the mobile app. Both roles (customer / entrepreneur) share one
 * wallet per user — only the auth cookie differs.
 *
 * @module lib/wallet
 */

import { io } from "socket.io-client";
import { API_BACKEND, getCookie } from "../reusables/shopBackendAuth";
import { connectChatSocket } from "./chatSocket";

// ============================================================================
// REQUEST HELPERS
// ============================================================================

/** @param {"customer"|"entrepreneur"} role */
function cookieNameFor(role) {
  return role === "entrepreneur" ? "entrepreneur_secret" : "customer_secret";
}

/**
 * Bearer header when the role cookie is readable; otherwise the Next proxy
 * attaches the HttpOnly cookie itself.
 * @param {"customer"|"entrepreneur"} role
 */
function authHeaders(role) {
  const headers = { "Content-Type": "application/json" };
  const token = getCookie(cookieNameFor(role));
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * @param {Record<string, any>} data
 * @param {Response} res
 */
function pickError(data, res) {
  const message = data?.error || data?.message;
  return typeof message === "string" && message.trim() ? message : `Request failed (${res.status})`;
}

/**
 * @param {"customer"|"entrepreneur"} role
 * @param {string} path - Backend path starting with `/`
 * @param {{ method?: string, body?: unknown }} [options]
 * @returns {Promise<Record<string, any>>}
 */
async function request(role, path, { method = "GET", body } = {}) {
  const res = await fetch(`${API_BACKEND}${path}`, {
    method,
    headers: authHeaders(role),
    credentials: "include",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(pickError(data, res));
  return data;
}

// ============================================================================
// SESSION
// ============================================================================

/**
 * Signed-in user for the role (id + email) via the site's session endpoint.
 * @param {"customer"|"entrepreneur"} role
 * @returns {Promise<{ id: number, email: string, name: string } | null>}
 */
export async function fetchWalletUser(role) {
  const headers = authHeaders(role);
  const res = await fetch("/api/user/authorization", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ role }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.bool) return null;
  const id = Number(data.id ?? data.data?.id);
  if (!Number.isFinite(id) || id <= 0) return null;
  return {
    id,
    email: String(data.data?.email ?? ""),
    name: String(data.data?.name ?? ""),
  };
}

// ============================================================================
// WALLET
// ============================================================================

export async function fetchWallet(role) {
  const data = await request(role, "/user/wallet");
  return data.wallet ?? null;
}

export async function fetchWalletTransactions(role) {
  const data = await request(role, "/user/wallet/transactions");
  return Array.isArray(data.transactions) ? data.transactions : [];
}

export async function fetchWalletRecipient(role, address) {
  const params = new URLSearchParams({ address: String(address ?? "").trim() });
  const data = await request(role, `/user/wallet/recipient?${params.toString()}`);
  return data.recipient ?? null;
}

export function sendWalletMoney(role, { address, amount, remark, pin }) {
  return request(role, "/user/wallet/send", { method: "POST", body: { address, amount, remark, pin } });
}

export function withdrawWalletMoney(role, { amount, pin, bank, accountNumber, accountName }) {
  return request(role, "/user/wallet/withdraw", {
    method: "POST",
    body: { amount, pin, bank, accountNumber, accountName },
  });
}

// ============================================================================
// WALLET PIN
// ============================================================================

export function createWalletPin(role, pin, confirm) {
  return request(role, "/user/wallet/pin", { method: "POST", body: { pin, confirm } });
}

export function changeWalletPin(role, current, pin, confirm) {
  return request(role, "/user/wallet/pin", { method: "PUT", body: { current, pin, confirm } });
}

export function verifyWalletPin(role, pin) {
  return request(role, "/user/wallet/pin/verify", { method: "POST", body: { pin } });
}

export function requestWalletPinReset(role, email) {
  return request(role, "/user/wallet/pin/recover", {
    method: "POST",
    body: { email: String(email ?? "").trim().toLowerCase() },
  });
}

export function verifyWalletPinReset(role, pin) {
  return request(role, "/user/wallet/pin/recover/verify", {
    method: "POST",
    body: { pin: String(pin ?? "").trim() },
  });
}

export function resetWalletPin(role, resetToken, pin, confirm) {
  return request(role, "/user/wallet/pin/recover/reset", {
    method: "POST",
    body: { resetToken, pin, confirm },
  });
}

// ============================================================================
// PAYOUT ACCOUNT (shop id 0 = the user's wallet payout account)
// ============================================================================

export async function fetchPayoutAccount(role, userId) {
  const data = await request(role, `/shop/payment/0/${userId}`);
  const row = data.payoutAccount;
  return row && typeof row === "object" ? row : null;
}

export async function fetchPayoutBanks(role, userId) {
  const data = await request(role, `/shop/payment/banks/${userId}`);
  return Array.isArray(data.banks) ? data.banks : [];
}

export function verifyPayoutAccount(role, userId, accountNumber, bankCode) {
  const q = new URLSearchParams({
    account_number: String(accountNumber).trim(),
    bank_code: String(bankCode).trim(),
  });
  return request(role, `/shop/payment/verify/${userId}?${q.toString()}`);
}

export function savePayoutAccount(role, userId, body, mode) {
  return request(role, `/shop/payment/0/${userId}`, { method: mode === "edit" ? "PUT" : "POST", body });
}

export function deletePayoutAccount(role, userId) {
  return request(role, `/shop/payment/0/${userId}`, { method: "DELETE" });
}

// ============================================================================
// LIVE UPDATES (`wallet_credited`)
// ============================================================================

/** @type {import('socket.io-client').Socket | null} */
let vendorSocket = null;

/**
 * Subscribes to `wallet_credited`. Customers reuse the chat socket; vendors get
 * their own connection. Returns an unsubscribe function (no-op when the socket
 * cannot connect — callers also poll).
 *
 * @param {"customer"|"entrepreneur"} role
 * @param {(payload: any) => void} handler
 * @returns {Promise<() => void>}
 */
export async function subscribeWalletCredited(role, handler) {
  try {
    let socket = null;
    if (role === "customer") {
      socket = await connectChatSocket();
    } else {
      const token = getCookie("entrepreneur_secret");
      const base = String(process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || "")
        .trim()
        .replace(/\/$/, "");
      if (token && base) {
        if (!vendorSocket) {
          vendorSocket = io(base, {
            autoConnect: false,
            transports: ["websocket", "polling"],
            reconnection: true,
            reconnectionAttempts: 5,
            auth: { token },
          });
        }
        if (!vendorSocket.connected) vendorSocket.connect();
        socket = vendorSocket;
      }
    }
    if (!socket) return () => {};
    socket.on("wallet_credited", handler);
    return () => socket.off("wallet_credited", handler);
  } catch {
    return () => {};
  }
}

// ============================================================================
// FORMATTING + TRANSACTIONS
// ============================================================================

/**
 * @param {number} value - Naira
 * @returns {string} e.g. `₦1,200.50`
 */
export function formatNairaValue(value) {
  const amount = Number(value);
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₦${safe.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** @param {number} kobo */
export function formatKobo(kobo) {
  return formatNairaValue(Number(kobo) / 100);
}

/**
 * Splits a balance so the decimals can be dimmed (`₦98,230` + `.02`).
 * @param {number} naira
 * @returns {{ whole: string, cents: string }}
 */
export function splitNaira(naira) {
  const [whole, cents] = formatNairaValue(naira).split(".");
  return { whole, cents: `.${cents ?? "00"}` };
}

/** @param {string|number|Date} value */
export function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const time = date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day} · ${time}`;
}

/**
 * Same wording as the app's `WalletTransactionRow` (plus order payments).
 * @param {string} type
 * @returns {{ title: string, credit: boolean, kind: string }}
 */
export function describeTransaction(type) {
  const kind = String(type ?? "").toLowerCase();
  if (kind === "topup") return { title: "Top up", credit: true, kind };
  if (kind === "receive") return { title: "Received", credit: true, kind };
  if (kind === "send") return { title: "Sent", credit: false, kind };
  if (kind === "withdraw") return { title: "Withdrawal", credit: false, kind };
  if (kind === "payment") return { title: "Order payment", credit: false, kind };
  return { title: "Transaction", credit: false, kind: "other" };
}

/**
 * Walks the history backwards from the current balance to rebuild the balance
 * after every transaction (used by the chart, the row sparklines and the
 * 7-day change).
 *
 * @param {Array<Record<string, any>>} transactions - Any order
 * @param {number} balanceKobo - Current balance
 * @returns {{
 *   items: Array<Record<string, any>>,
 *   points: Array<{ t: number, v: number }>,
 *   weekChangeKobo: number,
 *   weekChangePct: number | null,
 * }}
 */
export function buildWalletInsights(transactions, balanceKobo) {
  const current = Number.isFinite(Number(balanceKobo)) ? Number(balanceKobo) : 0;
  const sorted = [...(transactions || [])].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  let running = current;
  const items = sorted.map((tx) => {
    const { credit } = describeTransaction(tx.type);
    const amount = Number(tx.amount_kobo) || 0;
    const signed = credit ? amount : -amount;
    const row = { ...tx, signedKobo: signed, balanceAfterKobo: running };
    running -= signed;
    return row;
  });

  const now = Date.now();
  const startValue = running;
  const ascending = [...items].reverse();
  const firstTime = ascending.length ? new Date(ascending[0].created_at).getTime() : now - 86400000;
  const points = [{ t: firstTime - 3600000, v: startValue }];
  ascending.forEach((tx) => points.push({ t: new Date(tx.created_at).getTime(), v: tx.balanceAfterKobo }));
  points.push({ t: now, v: current });

  const weekAgo = now - 7 * 86400000;
  let base = startValue;
  ascending.forEach((tx) => {
    if (new Date(tx.created_at).getTime() <= weekAgo) base = tx.balanceAfterKobo;
  });
  const weekChangeKobo = current - base;
  const weekChangePct = base > 0 ? (weekChangeKobo / base) * 100 : null;

  return { items, points, weekChangeKobo, weekChangePct };
}
