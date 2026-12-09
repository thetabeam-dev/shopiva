import { Alert } from 'react-native';
import { apiFetch, apiFetchAuth, apiFetchAuthMultipart, toRnFilePart } from './client';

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
/** Escrow fee in naira for a goods subtotal in naira. Backend calculates from kobo. */
export async function fetchEscrowFee(subtotalNaira) {
  const subtotalKobo = Math.round(Number(subtotalNaira) * 100);
  if (!Number.isFinite(subtotalKobo) || subtotalKobo <= 0) return 0;
  const res = await apiFetch(`/escrow-fee?subtotal=${subtotalKobo}`);
  const data = await readJson(res);
  const kobo = Number(data?.escrow_fee);
  if (!Number.isFinite(kobo) || kobo < 0) throw new Error('Could not load the escrow fee.');
  return kobo / 100;
}

/**
 * Live platform promo offer config (for home claim modal / marketing copy).
 * @returns {Promise<{
 *   enabled: boolean;
 *   name: string;
 *   type: string;
 *   minimumOrderAmount: number;
 *   discountAmount: number;
 *   discountPercentage: number;
 *   maximumDiscount: number;
 *   freeShippingEnabled: boolean;
 *   freeShippingMinimumOrderAmount: number;
 *   freeShippingMaximumSubsidy: number;
 *   claimIntervalHours: number;
 *   claimIntervalMs: number;
 * }>}
 */
export async function fetchPromotionOffer() {
  const res = await apiFetch('/promotion');
  const data = await readJson(res);
  const free = data?.freeShipping && typeof data.freeShipping === 'object' ? data.freeShipping : {};
  const claimIntervalHours = Math.max(0, Number(data?.claimIntervalHours));
  const claimIntervalMsRaw = Number(data?.claimIntervalMs);
  const claimIntervalMs = Number.isFinite(claimIntervalMsRaw) && claimIntervalMsRaw >= 0
    ? claimIntervalMsRaw
    : Number.isFinite(claimIntervalHours)
      ? Math.round(claimIntervalHours * 60 * 60 * 1000)
      : 24 * 60 * 60 * 1000;
  return {
    enabled: Boolean(data?.enabled) || Boolean(free?.enabled),
    name: String(data?.name ?? '').trim(),
    type: String(data?.type ?? '').trim(),
    minimumOrderAmount: Math.max(0, Number(data?.minimumOrderAmount) || 0),
    discountAmount: Math.max(0, Number(data?.discountAmount) || 0),
    discountPercentage: Math.max(0, Number(data?.discountPercentage) || 0),
    maximumDiscount: Math.max(0, Number(data?.maximumDiscount) || 0),
    freeShippingEnabled: Boolean(free?.enabled),
    freeShippingMinimumOrderAmount: Math.max(0, Number(free?.minimumOrderAmount) || 0),
    freeShippingMaximumSubsidy: Math.max(0, Number(free?.maximumSubsidy) || 0),
    claimIntervalHours: Number.isFinite(claimIntervalHours) ? claimIntervalHours : 24,
    claimIntervalMs,
  };
}

/**
 * Platform promo quote for merchandise (and optional shipping) in naira.
 * @param {number} subtotalNaira
 * @param {number} [shippingNaira]
 * @returns {Promise<{
 *   discount: number;
 *   name: string;
 *   enabled: boolean;
 *   shippingSubsidy: number;
 *   customerShippingFee: number;
 *   originalShippingFee: number;
 *   freeShippingEligible: boolean;
 * }>}
 */
export async function fetchPromotion(subtotalNaira, shippingNaira = 0) {
  const subtotal = Number(subtotalNaira);
  const shipping = Math.max(0, Number(shippingNaira) || 0);
  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    return {
      discount: 0,
      name: '',
      enabled: false,
      minimumOrderAmount: 0,
      shippingSubsidy: 0,
      customerShippingFee: shipping,
      originalShippingFee: shipping,
      freeShippingEligible: false,
    };
  }
  const q = new URLSearchParams({ subtotal: String(subtotal) });
  if (shipping > 0) q.set('shipping', String(shipping));
  const res = await apiFetch(`/promotion?${q.toString()}`);
  const data = await readJson(res);
  const discount = Number(data?.discount) || 0;
  const free = data?.freeShipping && typeof data.freeShipping === 'object' ? data.freeShipping : {};
  const shippingSubsidy = Math.max(0, Number(free.shippingSubsidy) || 0);
  const originalShippingFee = Math.max(0, Number(free.originalShippingFee) || shipping);
  return {
    discount: discount > 0 ? discount : 0,
    name: String(data?.name ?? '').trim(),
    enabled: Boolean(data?.enabled),
    minimumOrderAmount: Math.max(0, Number(data?.minimumOrderAmount) || 0),
    shippingSubsidy,
    customerShippingFee: Math.max(0, Number(free.customerShippingFee) || (originalShippingFee - shippingSubsidy)),
    originalShippingFee,
    freeShippingEligible: Boolean(free.eligible),
    freeShippingEnabled: Boolean(free.enabled),
    freeShippingMinimumOrderAmount: Math.max(0, Number(free.minimumOrderAmount) || 0),
  };
}

/** @returns {Promise<{ orders: unknown[] }>} */
export async function fetchBuyerOrders() {
  const res = await apiFetchAuth('/buyer/orders');
  return readJson(res);
}
/** @returns {Promise<Array<Record<string, unknown>>>} */
export async function fetchBuyerProductPendingReviews() {
  const res = await apiFetchAuth('/buyer/product-pending-reviews');
  const data = await readJson(res);
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.pendingReviews)) return data.pendingReviews;
  return [];
}


/** @returns {Promise<{ order: Record<string, unknown> }>} */
export async function fetchBuyerOrder(orderId) {
  const id = encodeURIComponent(String(orderId ?? '').trim());
  if (!id) throw new Error('orderId is required');
  const res = await apiFetchAuth(`/buyer/orders/${id}`);
  return readJson(res);
}

/**
 * Upload dispute evidence image to Cloudinary via API.
 * POST /buyer/disputes/evidence-upload (multipart field `file`)
 * @param {{ uri: string; name: string; type: string }} file
 * @returns {Promise<{ url: string; image?: { url: string; public_id?: string } }>}
 */
export async function uploadDisputeEvidence(file) {
  const form = new FormData();
  form.append('file', toRnFilePart(file));
  const res = await apiFetchAuthMultipart('/buyer/disputes/evidence-upload', {
    method: 'POST',
    body: form,
  });
  return readJson(res);
}

/** @returns {Promise<{ returns: unknown[] }>} */
export async function fetchBuyerReturns() {
  const res = await apiFetchAuth('/buyer/returns');
  return readJson(res);
}

/** @returns {Promise<{ return: Record<string, unknown> }>} */
export async function fetchBuyerReturn(returnId) {
  const id = encodeURIComponent(String(returnId ?? '').trim());
  if (!id) throw new Error('returnId is required');
  const res = await apiFetchAuth(`/buyer/returns/${id}`);
  return readJson(res);
}


/**
 * @param {{ includeClosed?: boolean; backfill?: boolean }} [opts]
 * @returns {Promise<{ disputes: unknown[] }>}
 */
export async function fetchBuyerDisputes(opts = {}) {
  const q = new URLSearchParams();
  q.set('includeClosed', opts.includeClosed !== false ? 'true' : 'false');
  q.set('backfill', opts.backfill === true ? 'true' : 'false');
  const res = await apiFetchAuth(`/buyer/disputes?${q.toString()}`);
  return readJson(res);
}

/** @returns {Promise<{ dispute: Record<string, unknown> }>} */
export async function fetchBuyerDispute(disputeId) {
  const id = encodeURIComponent(String(disputeId ?? '').trim());
  if (!id) throw new Error('disputeId is required');
  const res = await apiFetchAuth(`/buyer/disputes/${id}`);
  return readJson(res);
}

/**
 * Open a dispute on an order (buyer).
 * @param {{
 *   order_id: number;
 *   reason: string;
 *   description?: string | null;
 *   metadata?: Record<string, unknown>;
 * }} body
 * @returns {Promise<{ message: string; dispute: Record<string, unknown> }>}
 */
export async function createBuyerDispute(body) {
  const res = await apiFetchAuth('/buyer/disputes', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return readJson(res);
}

export async function payAcceptedOrder(orderId, reference) {
  const res = await apiFetchAuth(`/buyer/orders/${encodeURIComponent(orderId)}/pay`, {
    method: 'POST',
    body: JSON.stringify({ reference }),
  });
  return readJson(res);
}

export async function fetchAwaitingShippingQuote(productId) {
  const res = await apiFetchAuth(`/buyer/products/${encodeURIComponent(productId)}/awaiting-shipping-quote`);
  return readJson(res);
}

/** @returns {Promise<{ lines: unknown[] }>} */
export async function fetchBuyerCart() {
  const res = await apiFetchAuth('/buyer/cart');
  return readJson(res);
}


/** @returns {Promise<{ lines: unknown[] }>} */
export async function fetchBuyerCartProductShopId(productId) {
  const res = await apiFetchAuth(`/buyer/cart/${productId}`);
  return readJson(res);
}

/**
 * Finish checkout after the wallet can cover the order.
 * Body: customer_id, shipping_address, tax, orders, reference.
 * @param {Record<string, unknown>} body
 */
export async function fetchOrderIdByReference(reference) {
  const ref = encodeURIComponent(String(reference ?? '').trim());
  if (!ref) return 0;
  const res = await apiFetchAuth(`/orders/by-reference/${ref}`);
  if (!res.ok) return 0;
  const data = await readJson(res);
  return Number(data?.order_id) || 0;
}

export async function completeCheckoutOrder(body) {
  const res = await apiFetchAuth('/buyer/checkout/complete', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return readJson(res);
}

export async function createUnpaidCheckoutOrder(body) {
  const res = await apiFetchAuth('/buyer/checkout/unpaid-order', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return readJson(res);
}

/**
 * @param {number} inventoryId
 * @param {number} [quantity]
 * @param {{ unitPrice?: number }} [opts] — when set (e.g. selected variant), stored as line snapshot after server validation
 * @returns {Promise<Record<string, unknown>>}
 */
export async function addBuyerCartLine(inventoryId, quantity = 1, opts = {}) {
  const unitPrice = opts && typeof opts === 'object' && 'unitPrice' in opts ? Number(/** @type {{ unitPrice?: unknown }} */ (opts).unitPrice) : NaN;
  const payload = {
    inventory_id: inventoryId,
    quantity: quantity ?? 1,
  };
  if (Number.isFinite(unitPrice) && unitPrice >= 0) {
    /** @type {Record<string, unknown>} */ (payload).unit_price = unitPrice;
  }
  const res = await apiFetchAuth('/buyer/cart', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return readJson(res);
}

/**
 * @param {number} cartItemId
 * @param {number} quantity
 * @returns {Promise<Record<string, unknown>>}
 */
export async function patchBuyerCartLine(cartItemId, quantity) {
  const res = await apiFetchAuth(`/buyer/cart/${encodeURIComponent(String(cartItemId))}`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
  return readJson(res);
}

/**
 * @param {number} cartItemId
 * @returns {Promise<Record<string, unknown>>}
 */
export async function deleteBuyerCartLine(cartItemId) {
  const res = await apiFetchAuth(`/buyer/cart/${encodeURIComponent(String(cartItemId))}`, {
    method: 'DELETE',
  });
  return readJson(res);
}

/** @param {number} [shopId] When omitted, returns all vendor-cart lines for the buyer. */
export async function fetchVendorOrder(shopId) {
  const sid = Number(shopId) || 0;
  const qs = sid > 0 ? `?shopId=${encodeURIComponent(String(sid))}` : '';
  const res = await apiFetchAuth(`/buyer/vendor-order${qs}`);
  return readJson(res);
}

/**
 * @param {{
 *   shopId: number;
 *   productId: number;
 *   inventoryId?: number;
 *   qty?: number;
 *   unitPrice?: number;
 *   variantLabel?: string;
 * }} line
 */
export async function postVendorOrderLine(line) {
  const res = await apiFetchAuth('/buyer/vendor-order', {
    method: 'POST',
    body: JSON.stringify({
      shop_id: line.shopId,
      product_id: line.productId,
      inventory_id: line.inventoryId,
      quantity: line.qty ?? 1,
      unit_price: line.unitPrice,
      variant_label: line.variantLabel,
    }),
  });
  return readJson(res);
}

export async function patchVendorOrderLine(lineId, quantity) {
  const res = await apiFetchAuth(`/buyer/vendor-order/${encodeURIComponent(String(lineId))}`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
  return readJson(res);
}

export async function deleteVendorOrderLine(lineId) {
  const res = await apiFetchAuth(`/buyer/vendor-order/${encodeURIComponent(String(lineId))}`, {
    method: 'DELETE',
  });
  return readJson(res);
}

export async function deleteVendorOrderShop(shopId) {
  const res = await apiFetchAuth(`/buyer/vendor-order/shop/${encodeURIComponent(String(shopId))}`, {
    method: 'DELETE',
  });
  return readJson(res);
}


/** @returns {Promise<Array<Record<string, unknown>>>} */
export async function fetchRecentlyViewedProducts() {
  const res = await apiFetchAuth('/buyer/recently-viewed');
  const data = await readJson(res);
  return Array.isArray(data?.products) ? data.products : [];
}

/** @returns {Promise<Array<Record<string, unknown>>>} */
export async function fetchRecentlyViewedShops() {
  const res = await apiFetchAuth('/buyer/recently-viewed-shops');
  const data = await readJson(res);
  return Array.isArray(data?.shops) ? data.shops : [];
}

export async function recordShopView(shopId) {
  const id = Number(shopId);
  if (!Number.isFinite(id) || id <= 0) return;
  const res = await apiFetchAuth('/buyer/recently-viewed-shops', {
    method: 'POST',
    body: JSON.stringify({ shopId: id }),
  });
  if (res.status === 204) return {};
  if (!res.ok) return {};
  return readJson(res);
}

export async function recordProductView(productId) {
  const id = Number(productId);
  if (!Number.isFinite(id) || id <= 0) return;
  const res = await apiFetchAuth('/buyer/recently-viewed', {
    method: 'POST',
    body: JSON.stringify({ productId: id }),
  });
  if (res.status === 204) return {};
  if (!res.ok) return {};
  return readJson(res);
}

export async function createProductReview(body) {
  const res = await apiFetchAuth('/buyer/product-review', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return readJson(res);
}

export async function createShopReview(body) {
  const res = await apiFetchAuth('/buyer/shop-review', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return readJson(res);
}
