import { db } from "../config/database.js";
import { getWalletByUserId, listWalletTransactions } from "../models/wallet.js";
import { productLabelsByParent } from "../transformers/productLabels.js";
import { findCustomerByIdentity } from "./customerIdentity.js";

export type FlowListItem = { id: string; title: string; description: string };

export type CustomerFlowStore = {
  customerId: (token: string) => Promise<string | null>;
  orders: (customerId: string) => Promise<FlowListItem[]>;
  order: (customerId: string, orderId: string) => Promise<Record<string, string> | null>;
  returns: (customerId: string) => Promise<FlowListItem[]>;
  disputes: (customerId: string) => Promise<FlowListItem[]>;
  wallet: (customerId: string) => Promise<{ balance: string; currency: string; transactions: FlowListItem[] }>;
  transactions: (customerId: string) => Promise<FlowListItem[]>;
};

function day(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? "Date unavailable";
}

function money(currency: string, amount: number): string {
  const formatted = amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${currency || "NGN"} ${formatted}`;
}

function clip(value: string, max: number): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return "Not available";
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function placeholder(id: string, title: string, description: string): FlowListItem[] {
  return [{ id, title, description }];
}

async function customerIdForToken(token: string): Promise<string | null> {
  const { resolveFlowSession } = await import("./flowSession.js");
  const session = await resolveFlowSession(token);
  if (session?.customerId) return session.customerId;
  const identity = session ? { phone: session.phone, bsuid: session.bsuid } : null;
  if (!identity) return null;
  const linked = await findCustomerByIdentity(identity);
  return "id" in linked ? linked.id : null;
}

async function ordersForCustomer(customerId: string): Promise<FlowListItem[]> {
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    fulfillment_status: string | null;
    total_paid: string | null;
    currency: string | null;
    created_at: string | null;
  }>(
    `SELECT id, fulfillment_status, total_paid::text AS total_paid, currency, created_at::text AS created_at
     FROM orders
     WHERE customer_id = $1
     ORDER BY created_at DESC
     LIMIT 10`,
    [customerId],
  );
  if (rows.length === 0) return placeholder("0", "No orders yet", "Your orders will appear here.");
  const labels = await productLabelsByParent(pool, "order_items", "order_id", rows.map((row) => Number(row.id)));
  return rows.map((row) => ({
    id: String(row.id),
    title: clip(`Order #${row.id} - ${money(row.currency || "NGN", Number(row.total_paid || 0))}`, 80),
    description: clip(`${labels.get(Number(row.id)) || "Order items"} · ${row.fulfillment_status || "processing"} · ${day(row.created_at)}`, 300),
  }));
}

async function orderForCustomer(customerId: string, orderId: string): Promise<Record<string, string> | null> {
  if (!/^\d+$/.test(orderId) || orderId === "0") return null;
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    fulfillment_status: string | null;
    total_paid: string | null;
    currency: string | null;
    created_at: string | null;
  }>(
    `SELECT id, fulfillment_status, total_paid::text AS total_paid, currency, created_at::text AS created_at
     FROM orders
     WHERE id = $1 AND customer_id = $2
     LIMIT 1`,
    [orderId, customerId],
  );
  const row = rows[0];
  if (!row) return null;
  const labels = await productLabelsByParent(pool, "order_items", "order_id", [Number(row.id)]);
  return {
    order_reference: `Order #${row.id}`,
    product_info: clip(labels.get(Number(row.id)) || "Order items", 300),
    order_status: row.fulfillment_status || "processing",
    order_date: day(row.created_at),
    order_amount: money(row.currency || "NGN", Number(row.total_paid || 0)),
  };
}

async function returnsForCustomer(customerId: string): Promise<FlowListItem[]> {
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    order_id: string;
    status: string | null;
    created_at: string | null;
  }>(
    `SELECT id, order_id, status, created_at::text AS created_at
     FROM returns
     WHERE customer_id = $1
     ORDER BY created_at DESC
     LIMIT 10`,
    [customerId],
  );
  if (rows.length === 0) return placeholder("0", "No returns yet", "Your return requests will appear here.");
  return rows.map((row) => ({
    id: String(row.id),
    title: clip(`Return #${row.id}`, 80),
    description: clip(`Order #${row.order_id} · ${row.status || "processing"} · ${day(row.created_at)}`, 300),
  }));
}

async function disputesForCustomer(customerId: string): Promise<FlowListItem[]> {
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    dispute_ref: string | null;
    order_id: string | null;
    status: string | null;
    created_at: string | null;
  }>(
    `SELECT id, dispute_ref, order_id::text AS order_id, status, created_at::text AS created_at
     FROM disputes
     WHERE customer_id = $1
     ORDER BY created_at DESC
     LIMIT 10`,
    [Number(customerId)],
  );
  if (rows.length === 0) return placeholder("0", "No disputes yet", "Your disputes will appear here.");
  return rows.map((row) => ({
    id: String(row.id),
    title: clip(row.dispute_ref || `Dispute #${row.id}`, 80),
    description: clip(`Order #${row.order_id || "unknown"} · ${row.status || "open"} · ${day(row.created_at)}`, 300),
  }));
}

function transactionItem(row: {
  id: string;
  type: string | null;
  amount_kobo: string | number | null;
  reference: string | null;
  status: string | null;
  description: string | null;
  created_at: string | Date | null;
}): FlowListItem {
  const amount = Number(row.amount_kobo || 0) / 100;
  return {
    id: String(row.id),
    title: clip(`${row.type || "Transaction"} - ${money("NGN", amount)}`, 80),
    description: clip(`${row.reference || "No reference"} · ${row.description || row.type || "Wallet"} · ${row.status || "pending"} · ${day(row.created_at)}`, 300),
  };
}

async function walletForCustomer(customerId: string): Promise<{ balance: string; currency: string; transactions: FlowListItem[] }> {
  const userId = Number(customerId);
  const wallet = Number.isInteger(userId) ? await getWalletByUserId(userId) : null;
  const pool = await db();
  const currencyRow = Number.isInteger(userId)
    ? await pool.query<{ currency: string | null }>(`SELECT currency FROM wallets WHERE user_id = $1 LIMIT 1`, [userId])
    : { rows: [] };
  const currency = currencyRow.rows[0]?.currency || "NGN";
  const balanceKobo = Number(wallet?.balance_kobo ?? 0);
  const rows = Number.isInteger(userId) ? await listWalletTransactions(userId) : [];
  const transactions = rows.slice(0, 5).map((row) => transactionItem(row as Parameters<typeof transactionItem>[0]));
  return {
    balance: money(currency, balanceKobo / 100),
    currency,
    transactions: transactions.length > 0 ? transactions : placeholder("0", "No transactions yet", "Wallet activity will appear here."),
  };
}

async function transactionsForCustomer(customerId: string): Promise<FlowListItem[]> {
  const userId = Number(customerId);
  const rows = Number.isInteger(userId) ? await listWalletTransactions(userId) : [];
  if (rows.length === 0) return placeholder("0", "No transactions yet", "Wallet activity will appear here.");
  return rows.map((row) => transactionItem(row as Parameters<typeof transactionItem>[0]));
}

export const databaseCustomers: CustomerFlowStore = {
  customerId: customerIdForToken,
  orders: ordersForCustomer,
  order: orderForCustomer,
  returns: returnsForCustomer,
  disputes: disputesForCustomer,
  wallet: walletForCustomer,
  transactions: transactionsForCustomer,
};
