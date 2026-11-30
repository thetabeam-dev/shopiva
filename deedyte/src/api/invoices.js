import { apiFetchAuth } from './client';

/**
 * @param {Response} res
 * @returns {Promise<Record<string, unknown>>}
 */
async function readJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint =
      data?.error ||
      data?.message ||
      (typeof data?.details === 'string' ? data.details : null) ||
      `Request failed (HTTP ${res.status})`;
    throw new Error(hint);
  }
  return data;
}

/**
 * Customer: create an open invoice request (share link; any vendor can claim).
 * @param {{
 *   customer: { name: string; phone: string; email: string };
 *   shippingAddress: Record<string, unknown>;
 * }} payload
 */
export async function createInvoiceRequest(payload) {
  const res = await apiFetchAuth('/buyer/invoices/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson(res);
  return data?.invoice ?? data;
}

/** @param {string} token */
export async function fetchVendorInvoiceByToken(token) {
  const t = encodeURIComponent(String(token ?? '').trim());
  if (!t) throw new Error('token is required');
  const res = await apiFetchAuth(`/vendor/invoices/token/${t}`);
  const data = await readJson(res);
  return data?.invoice ?? null;
}

/**
 * @param {string} token
 * @param {number} shopId
 */
export async function claimVendorInvoiceByToken(token, shopId) {
  const t = encodeURIComponent(String(token ?? '').trim());
  if (!t) throw new Error('token is required');
  const res = await apiFetchAuth(`/vendor/invoices/token/${t}/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shopId: Number(shopId) }),
  });
  const data = await readJson(res);
  return data?.invoice ?? data;
}

/** @returns {Promise<Array<Record<string, unknown>>>} */
export async function fetchBuyerInvoices() {
  const res = await apiFetchAuth('/buyer/invoices');
  const data = await readJson(res);
  return Array.isArray(data?.invoices) ? data.invoices : [];
}

/** @param {number|string} invoiceId */
export async function fetchBuyerInvoice(invoiceId) {
  const id = encodeURIComponent(String(invoiceId ?? '').trim());
  if (!id) throw new Error('invoiceId is required');
  const res = await apiFetchAuth(`/buyer/invoices/${id}`);
  const data = await readJson(res);
  return data?.invoice ?? null;
}

/**
 * Vendor: list invoice requests (default status=requested).
 * @param {string} [status]
 */
export async function fetchVendorInvoices(status = 'requested') {
  const q = new URLSearchParams({ status: String(status || 'requested') });
  const res = await apiFetchAuth(`/vendor/invoices?${q.toString()}`);
  const data = await readJson(res);
  return Array.isArray(data?.invoices) ? data.invoices : [];
}

/** @param {number|string} invoiceId */
export async function fetchVendorInvoice(invoiceId) {
  const id = encodeURIComponent(String(invoiceId ?? '').trim());
  if (!id) throw new Error('invoiceId is required');
  const res = await apiFetchAuth(`/vendor/invoices/${id}`);
  const data = await readJson(res);
  return data?.invoice ?? null;
}

/**
 * Vendor: fill items + shipping + delivery and issue for payment.
 * @param {number|string} invoiceId
 * @param {{
 *   items: Array<{ title: string; qty: number; unit: number; image?: string }>;
 *   shippingFee: number;
 *   deliveryTime: string;
 *   deliveryTimeKey?: string;
 *   shopId?: number;
 *   shareToken?: string;
 * }} payload
 */
export async function issueVendorInvoice(invoiceId, payload) {
  const numericId = Number(invoiceId);
  const token = String(payload?.shareToken ?? '').trim();
  const path =
    Number.isFinite(numericId) && numericId > 0
      ? `/vendor/invoices/${encodeURIComponent(String(numericId))}/issue`
      : token
        ? `/vendor/invoices/token/${encodeURIComponent(token)}/issue`
        : '';
  if (!path) throw new Error('invoiceId or shareToken is required');
  const res = await apiFetchAuth(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson(res);
  return data?.invoice ?? data;
}
