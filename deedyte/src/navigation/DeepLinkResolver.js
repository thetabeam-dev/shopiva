const SITE_ORIGIN = 'https://www.deedyte.com';

/**
 * Turns a backend-resolved deferred destination into a site URL the existing
 * pending-link queue already understands. Clipboard text is never used here.
 * @param {unknown} destination
 * @returns {string | null}
 */
export function destinationToLink(destination) {
  if (!destination || typeof destination !== 'object') return null;
  const type = String(destination.type || '');
  if (type === 'PRODUCT_DETAILS') {
    const productId = String(destination.productId || '').trim();
    return /^\d+$/.test(productId) ? `${SITE_ORIGIN}/product/${productId}` : null;
  }
  if (type === 'SHOP_DETAILS') {
    const shopId = String(destination.shopId || '').trim();
    const slug = String(destination.slug || '').trim();
    if (/^\d+$/.test(shopId)) return `${SITE_ORIGIN}/shop/${shopId}`;
    return slug ? `${SITE_ORIGIN}/store/${encodeURIComponent(slug)}` : null;
  }
  if (type === 'ORDER_DETAILS') {
    const orderId = String(destination.orderId || '').trim();
    return /^\d+$/.test(orderId) ? `${SITE_ORIGIN}/order/${orderId}` : null;
  }
  if (type === 'REFERRAL') {
    const referralCode = String(destination.referralCode || '').trim();
    return /^[A-Za-z0-9_-]{2,64}$/.test(referralCode)
      ? `${SITE_ORIGIN}/referral/${encodeURIComponent(referralCode)}`
      : null;
  }
  return null;
}

/**
 * @param {unknown} payload
 * @returns {string | null}
 */
export function linkFromResolvedPayload(payload) {
  if (!payload || typeof payload !== 'object' || payload.success !== true) return null;
  return destinationToLink(payload.destination);
}
