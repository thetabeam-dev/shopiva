import { db } from "../config/database.js";
import { getWalletByUserId, listWalletTransactions } from "../models/wallet.js";
import { productLabelsByParent } from "../transformers/productLabels.js";
import { findCustomerByIdentity } from "./customerIdentity.js";
import { orderDetailsForCustomer, type FlowOrderDetails } from "./flowOrderDetails.js";

export type FlowListItem = { id: string; title: string; description: string };

export type CustomerFlowStore = {
  customerId: (token: string) => Promise<string | null>;
  orders: (customerId: string) => Promise<FlowListItem[]>;
  order: (customerId: string, orderId: string) => Promise<FlowOrderDetails | Record<string, unknown> | null>;
  returns: (customerId: string) => Promise<FlowListItem[]>;
  returnRequest: (customerId: string, returnId: string) => Promise<Record<string, string> | null>;
  disputes: (customerId: string) => Promise<FlowListItem[]>;
  dispute: (customerId: string, disputeId: string) => Promise<Record<string, string> | null>;
  wallet: (customerId: string) => Promise<{ balance: string; currency: string; transactions: FlowListItem[] }>;
  walletFunding: (customerId: string) => Promise<{ bank: string; accountName: string; accountNumber: string }>;
  transactions: (customerId: string) => Promise<FlowListItem[]>;
  transaction: (customerId: string, transactionId: string) => Promise<Record<string, string> | null>;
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
  if (rows.length === 0) return placeholder("0", "No orders yet", "You haven't placed any orders yet.");
  const labels = await productLabelsByParent(pool, "order_items", "order_id", rows.map((row) => Number(row.id)));
  return rows.map((row) => ({
    id: String(row.id),
    title: clip(`Order #${row.id}`, 30),
    description: clip(`${labels.get(Number(row.id)) || "Order items"} · ${money(row.currency || "NGN", Number(row.total_paid || 0))} · ${row.fulfillment_status || "processing"} · ${day(row.created_at)}`, 300),
  }));
}

async function orderForCustomer(customerId: string, orderId: string): Promise<FlowOrderDetails | null> {
  return orderDetailsForCustomer(customerId, orderId);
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
  if (rows.length === 0) return placeholder("0", "No returns yet", "You don't have any return requests.");
  return rows.map((row) => ({
    id: String(row.id),
    title: clip(`Return #${row.id}`, 30),
    description: clip(`Order #${row.order_id} · ${row.status || "processing"} · ${day(row.created_at)}`, 300),
  }));
}

async function returnForCustomer(customerId: string, returnId: string): Promise<Record<string, string> | null> {
  if (!/^\d+$/.test(returnId) || returnId === "0") return null;
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    order_id: string;
    status: string | null;
    created_at: string | null;
  }>(
    `SELECT id, order_id, status, created_at::text AS created_at
     FROM returns
     WHERE id = $1 AND customer_id = $2
     LIMIT 1`,
    [returnId, customerId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    return_reference: `Return #${row.id}`,
    order_reference: `Order #${row.order_id}`,
    return_status: row.status || "processing",
    return_date: day(row.created_at),
  };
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
  if (rows.length === 0) return placeholder("0", "No disputes yet", "You don't have any disputes.");
  return rows.map((row) => ({
    id: String(row.id),
    title: clip(row.dispute_ref || `Dispute #${row.id}`, 30),
    description: clip(`Order #${row.order_id || "unknown"} · ${row.status || "open"} · ${day(row.created_at)}`, 300),
  }));
}

async function disputeForCustomer(customerId: string, disputeId: string): Promise<Record<string, string> | null> {
  if (!/^\d+$/.test(disputeId) || disputeId === "0") return null;
  const pool = await db();
  const { rows } = await pool.query<{
    id: number;
    dispute_ref: string | null;
    order_id: string | null;
    status: string | null;
    reason: string | null;
    created_at: string | null;
  }>(
    `SELECT id, dispute_ref, order_id::text AS order_id, status, reason, created_at::text AS created_at
     FROM disputes
     WHERE id = $1 AND customer_id = $2
     LIMIT 1`,
    [disputeId, Number(customerId)],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    dispute_reference: row.dispute_ref || `Dispute #${row.id}`,
    order_reference: `Order #${row.order_id || "unknown"}`,
    dispute_status: row.status || "open",
    dispute_date: day(row.created_at),
    dispute_reason: clip(row.reason || "No reason provided.", 300),
  };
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
  const kind = (row.type || "transaction").toLowerCase();
  const signed = kind === "debit" ? `-${money("NGN", amount)}` : `+${money("NGN", amount)}`;
  const label = kind === "debit" ? "Debit" : kind === "credit" ? "Credit" : "Transaction";
  return {
    id: String(row.id),
    title: clip(`${label} · ${row.description || row.type || "Wallet"}`, 30),
    description: clip(`${signed} · ${row.status || "pending"} · ${day(row.created_at)}`, 300),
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
    transactions: transactions.length > 0 ? transactions : placeholder("0", "No transactions yet", "No wallet transactions yet."),
  };
}

async function walletFundingForCustomer(customerId: string): Promise<{ bank: string; accountName: string; accountNumber: string }> {
  const userId = Number(customerId);
  const wallet = Number.isInteger(userId) ? await getWalletByUserId(userId) : null;
  const bank = String(wallet?.bank_name ?? "").trim();
  const accountName = String(wallet?.account_name ?? "").trim();
  const accountNumber = String(wallet?.account_number ?? "").trim();
  return {
    bank: bank || "Not available yet",
    accountName: accountName || "Not available yet",
    accountNumber: accountNumber || "Not available yet",
  };
}

async function transactionsForCustomer(customerId: string): Promise<FlowListItem[]> {
  const userId = Number(customerId);
  const rows = Number.isInteger(userId) ? await listWalletTransactions(userId) : [];
  if (rows.length === 0) return placeholder("0", "No transactions yet", "No wallet transactions yet.");
  return rows.map((row) => transactionItem(row as Parameters<typeof transactionItem>[0]));
}

async function transactionForCustomer(customerId: string, transactionId: string): Promise<Record<string, string> | null> {
  if (!transactionId || transactionId === "0") return null;
  const userId = Number(customerId);
  if (!Number.isInteger(userId) || userId <= 0) return null;
  const pool = await db();
  const { rows } = await pool.query<{
    id: string;
    type: string | null;
    amount_kobo: string | number | null;
    reference: string | null;
    status: string | null;
    description: string | null;
    created_at: string | Date | null;
  }>(
    `SELECT t.id, t.type, t.amount_kobo, t.reference, t.status, t.description, t.created_at
     FROM wallet_transactions t
     INNER JOIN wallets w ON w.id = t.wallet_id
     WHERE t.id = $1 AND w.user_id = $2
     LIMIT 1`,
    [transactionId, userId],
  );
  const row = rows[0];
  if (!row) return null;
  const item = transactionItem(row);
  return {
    transaction_reference: item.title,
    transaction_amount: item.description.split(" · ")[0] || item.description,
    transaction_status: row.status || "pending",
    transaction_date: day(row.created_at),
    transaction_description: clip(row.description || row.reference || "Wallet transaction", 300),
  };
}

export const databaseCustomers: CustomerFlowStore = {
  customerId: customerIdForToken,
  orders: ordersForCustomer,
  order: orderForCustomer,
  returns: returnsForCustomer,
  returnRequest: returnForCustomer,
  disputes: disputesForCustomer,
  dispute: disputeForCustomer,
  wallet: walletForCustomer,
  walletFunding: walletFundingForCustomer,
  transactions: transactionsForCustomer,
  transaction: transactionForCustomer,
};
