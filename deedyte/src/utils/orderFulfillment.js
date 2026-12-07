import { isPickupFulfillment } from './shopLocation';

/** @param {unknown} meta */
function parseEventMeta(meta) {
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    return /** @type {Record<string, unknown>} */ (meta);
  }
  if (typeof meta === 'string' && meta.trim()) {
    try {
      const parsed = JSON.parse(meta);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return /** @type {Record<string, unknown>} */ (parsed);
      }
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * True when the buyer chose pickup at the vendor shop.
 * Prefers explicit fulfillment flags; falls back to chat-invoice locked fee of ₦0.
 *
 * @param {{
 *   shippingAddress?: unknown;
 *   shippingMethod?: unknown;
 *   shippingFee?: unknown;
 *   orderEvents?: unknown;
 *   fulfillment?: unknown;
 *   isPickup?: unknown;
 * }} input
 */
export function isOrderPickupFulfillment(input) {
  if (input?.isPickup === true || input?.is_pickup === true) return true;
  const fulfillment = String(input?.fulfillment ?? '').trim().toLowerCase();
  if (fulfillment === 'pickup') return true;
  if (String(input?.shippingMethod ?? '').trim() === 'customer_pickup') return true;
  if (isPickupFulfillment(input?.shippingAddress)) return true;

  const events = Array.isArray(input?.orderEvents) ? input.orderEvents : [];
  const paid =
    events.find((row) => String(row?.stage ?? '').toLowerCase() === 'payment_received')
    || events.find((row) => String(row?.event_type ?? '').toLowerCase() === 'payment')
    || null;
  const meta = parseEventMeta(paid?.meta);
  const feeStatus = String(meta.shipping_fee_status ?? '').trim().toLowerCase();
  const estimated = Number(meta.estimated_shipping_fee);
  const fee = Number(input?.shippingFee);
  // Chat invoices lock shipping at pay time. Locked ₦0 means pickup (delivery invoices set a fee).
  if (feeStatus === 'set' && Number.isFinite(fee) && fee === 0) return true;
  if (feeStatus === 'set' && Number.isFinite(estimated) && estimated === 0) return true;
  return false;
}
