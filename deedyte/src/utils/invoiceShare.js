import { Share } from 'react-native';

const PUBLIC_INVOICE_BASE = 'https://www.deedyte.com/invoice';

/**
 * @param {Record<string, unknown> | null | undefined} invoice
 * @returns {string}
 */
export function invoiceShareUrlFromRow(invoice) {
  const fromApi = String(invoice?.share_url ?? '').trim();
  if (fromApi) return fromApi;
  const token = String(invoice?.share_token ?? '').trim();
  if (!token) return '';
  return `${PUBLIC_INVOICE_BASE}/${encodeURIComponent(token)}`;
}

/**
 * @param {Record<string, unknown> | null | undefined} invoice
 * @param {{ forVendor?: boolean }} [opts]
 */
export async function shareInvoiceLink(invoice, opts = {}) {
  const url = invoiceShareUrlFromRow(invoice);
  if (!url) return false;
  const no = String(invoice?.invoice_no ?? '').trim();
  const forVendor = Boolean(opts.forVendor);
  const message = forVendor
    ? `DeeDyte invoice${no ? ` ${no}` : ''}:\n${url}`
    : `Please open this DeeDyte invoice request and add your items, shipping fee, and delivery time:\n${url}`;
  try {
    await Share.share({
      message,
      url,
      title: no ? `Invoice ${no}` : 'Invoice request',
    });
    return true;
  } catch {
    return false;
  }
}



