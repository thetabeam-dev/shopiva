import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, NativeModules, Platform } from 'react-native';
import { apiFetch } from '../api/client';
import { getStorefrontProduct, getStorefrontShop } from '../api/storefront';
import { normalizeStorefrontProductDetail } from '../utils/storefrontProductNormalize';
import { getProductImageUri } from '../utils/productImageUtils';
import { fetchVendorInvoiceByToken } from '../api/invoices';
import { navigateToActivitiesScreen, navigateToVendorInvoiceFromShare, navigationRef } from '../navigation/root';
import { consumeIosClipboardDeferredLink } from '../services/deferredDeepLinkService';

const KEY_PENDING_LINK = '@deedyte/deferred_link';
const KEY_PENDING_LINK_AT = '@deedyte/deferred_link_at';
/** A link the user never got to open is dropped after this long. */
const PENDING_LINK_TTL_MS = 24 * 60 * 60 * 1000;

/** Buyer app routes under `/store/…` that are not a public shop slug. */
const STORE_APP_SEGMENTS = new Set([
  'cart',
  'checkouts',
  'orders',
  'disputes',
  'inbox',
]);

/** @type {Promise<string | null> | null} */
let referrerRead = null;

/** @param {string} url */
async function savePendingLink(url) {
  await AsyncStorage.multiSet([
    [KEY_PENDING_LINK, url],
    [KEY_PENDING_LINK_AT, String(Date.now())],
  ]).catch(() => {});
}

/** @returns {Promise<string | null>} */
async function readStoredLink() {
  const pairs = await AsyncStorage.multiGet([KEY_PENDING_LINK, KEY_PENDING_LINK_AT]).catch(() => null);
  const link = pairs?.[0]?.[1] ?? null;
  if (!link) return null;
  const savedAt = Number(pairs?.[1]?.[1]);
  if (!savedAt || Date.now() - savedAt > PENDING_LINK_TTL_MS) {
    await AsyncStorage.multiRemove([KEY_PENDING_LINK, KEY_PENDING_LINK_AT]).catch(() => {});
    return null;
  }
  return link;
}

/** Replaces the saved deferred link, used after a magic sign-in reveals checkout. */
export async function replacePendingDeferredLink(url) {
  const next = String(url || '').trim();
  if (!next) return;
  await savePendingLink(next);
  referrerRead = Promise.resolve(next);
}

/** Forgets the saved deferred link without opening it. */
export async function discardPendingDeferredLink() {
  await AsyncStorage.multiRemove([KEY_PENDING_LINK, KEY_PENDING_LINK_AT]).catch(() => {});
  referrerRead = Promise.resolve(null);
}

/**
 * @param {string | null | undefined} link
 * @returns {string[]}
 */
function pathSegments(link) {
  if (!link) return [];
  try {
    const raw = String(link);
    const url = raw.startsWith('/') ? new URL(raw, 'https://www.deedyte.com') : new URL(raw);
    return url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return [];
  }
}

/** @param {string | null | undefined} link */
function linkSearchParams(link) {
  try {
    const raw = String(link || '');
    const url = raw.startsWith('/') ? new URL(raw, 'https://www.deedyte.com') : new URL(raw);
    return url.searchParams;
  } catch {
    return new URLSearchParams();
  }
}

/** @param {string} token */
function magicRedirectPath(token) {
  const part = String(token || '').split('.')[1];
  if (!part) return '';
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4);
    const json = typeof atob === 'function' ? atob(padded) : '';
    const claims = JSON.parse(json);
    return typeof claims?.redirect === 'string' ? claims.redirect : '';
  } catch {
    return '';
  }
}

/**
 * Accepts the site product PDP: `/{productId}`
 * @param {string | null | undefined} link
 * @returns {{ slug: string | null; productId: number } | null}
 */
export function productFromLink(link) {
  const segments = pathSegments(link);
  const productIdRaw =
    segments.length === 1 && /^\d+$/.test(segments[0])
      ? segments[0]
      : segments.length === 2 && segments[0] === 'product' && /^\d+$/.test(segments[1])
        ? segments[1]
        : '';
  const productId = Number(productIdRaw);
  if (!Number.isInteger(productId) || productId <= 0) return null;
  return { slug: null, productId };
}

/**
 * Accepts the public shop storefront: `/store/<slug>`
 * (not `/store/<slug>/<id>`, and not `/store/cart`, inbox, etc.).
 * @param {string | null | undefined} link
 * @returns {{ slug: string } | null}
 */
export function storeFromLink(link) {
  const segments = pathSegments(link);
  if (segments.length !== 2 || (segments[0] !== 'store' && segments[0] !== 'shop')) return null;
  const slug = String(segments[1] || '').trim();
  if (!slug || STORE_APP_SEGMENTS.has(slug.toLowerCase())) return null;
  if (segments[0] === 'store' && /^\d+$/.test(slug)) return null;
  return { slug };
}

/**
 * Accepts `/referral/<code>`.
 * @param {string | null | undefined} link
 * @returns {{ referralCode: string } | null}
 */
export function referralFromLink(link) {
  const segments = pathSegments(link);
  if (segments.length !== 2 || segments[0] !== 'referral') return null;
  const referralCode = String(segments[1] || '').trim();
  if (!/^[A-Za-z0-9_-]{2,64}$/.test(referralCode)) return null;
  return { referralCode };
}

/**
 * Accepts numeric order links: `/order/<orderId>`.
 * Signed WhatsApp order tokens stay on `orderFromLink`.
 * @param {string | null | undefined} link
 * @returns {{ orderId: string } | null}
 */
export function numericOrderFromLink(link) {
  const segments = pathSegments(link);
  if (segments.length !== 2 || segments[0] !== 'order') return null;
  const orderId = String(segments[1] || '').trim();
  if (!/^\d+$/.test(orderId)) return null;
  return { orderId };
}

/**
 * Accepts shared invoice requests: `/invoice/<shareToken>`
 * @param {string | null | undefined} link
 * @returns {{ shareToken: string } | null}
 */
export function invoiceFromLink(link) {
  if (!link) return null;
  try {
    if (String(link).startsWith('deedyte://invoice/')) {
      const token = decodeURIComponent(String(link).replace(/^deedyte:\/\/invoice\//i, '').split(/[?#]/)[0] || '').trim();
      return token ? { shareToken: token } : null;
    }
  } catch {
    // fall through
  }
  const segments = pathSegments(link);
  if (segments.length !== 2 || segments[0] !== 'invoice') return null;
  const shareToken = String(segments[1] || '').trim();
  if (!shareToken || shareToken.length < 8) return null;
  return { shareToken };
}

/**
 * Accepts signed WhatsApp order links: `/order/<token>` or `deedyte://order/<token>`
 * @param {string | null | undefined} link
 * @returns {{ orderToken: string, vendor: boolean } | null}
 */
export function orderFromLink(link) {
  if (!link) return null;
  const vendor = orderLinkIsVendor(link);
  try {
    if (String(link).startsWith('deedyte://order/')) {
      const token = decodeURIComponent(String(link).replace(/^deedyte:\/\/order\//i, '').split(/[?#]/)[0] || '').trim();
      return token ? { orderToken: token, vendor } : null;
    }
  } catch {
    // fall through
  }
  const segments = pathSegments(link);
  const params = linkSearchParams(link);
  if (segments[0] === 'auth' && segments[1] === 'whatsapp' && segments[2] === 'order') {
    const orderToken = String(params.get('t') || '').trim();
    if (!orderToken || orderToken.length < 8) return null;
    return { orderToken, vendor };
  }
  if (segments.length !== 2 || segments[0] !== 'order') return null;
  const orderToken = String(segments[1] || '').trim();
  if (!orderToken || orderToken.length < 8) return null;
  return { orderToken, vendor };
}

/** @param {string | null | undefined} link */
function orderLinkIsVendor(link) {
  try {
    const raw = String(link || '');
    const query = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1).split('#')[0] : '';
    return new URLSearchParams(query).get('as') === 'vendor';
  } catch {
    return false;
  }
}

/**
 * WhatsApp checkout: `/checkouts?product=…` or the magic sign-in URL that
 * redirects there (`/auth/whatsapp?token=…`).
 * @param {string | null | undefined} link
 * @returns {{
 *   productId: number;
 *   quantity: number;
 *   inventoryId: string;
 *   variantId: string;
 *   choice: string;
 *   magicToken: string;
 *   checkoutPath: string;
 * } | null}
 */
export function checkoutFromLink(link) {
  if (!link) return null;
  const segments = pathSegments(link);
  const params = linkSearchParams(link);
  let checkoutPath = '';
  let magicToken = '';

  if (segments[0] === 'auth' && segments[1] === 'whatsapp') {
    magicToken = String(params.get('token') || '').trim();
    const redirect = magicRedirectPath(magicToken);
    if (!redirect) return magicToken ? {
      productId: 0,
      quantity: 1,
      inventoryId: '',
      variantId: '',
      choice: '',
      magicToken,
      checkoutPath: '',
    } : null;
    const checkout = checkoutFromLink(redirect);
    return checkout ? { ...checkout, magicToken } : null;
  }

  if (segments[0] !== 'checkouts') return null;
  const productId = Number(params.get('product'));
  if (!Number.isInteger(productId) || productId <= 0) return null;
  const quantity = Math.max(1, Math.trunc(Number(params.get('qty')) || 1));
  checkoutPath = `/checkouts?${params.toString()}`;
  return {
    productId,
    quantity,
    inventoryId: String(params.get('inventory') || '').trim(),
    variantId: String(params.get('variant') || '').trim(),
    choice: String(params.get('choice') || '').trim().toLowerCase(),
    magicToken,
    checkoutPath,
  };
}

/** @param {string | null | undefined} link */
function isDeferredLink(link) {
  return Boolean(
    productFromLink(link)
    || storeFromLink(link)
    || invoiceFromLink(link)
    || orderFromLink(link)
    || numericOrderFromLink(link)
    || referralFromLink(link)
    || checkoutFromLink(link),
  );
}

/** @returns {Promise<string | null>} */
async function readAndroidInstallReferrer() {
  if (!NativeModules.InstallReferrer) return null;
  const raw = await NativeModules.InstallReferrer.getReferrer();
  if (!raw) return null;
  return new URLSearchParams(raw).get('deeplink');
}

/**
 * Reads the Play install referrer once per launch and keeps a product/store/
 * invoice link in storage until the user is signed in. iOS has no install
 * referrer; installed iOS apps get links through Universal Links
 * (`queueProductLink`).
 * @returns {Promise<string | null>}
 */
export function loadPendingDeferredLink() {
  if (!referrerRead) {
    referrerRead = (async () => {
      const stored = await readStoredLink();
      if (stored) return stored;
      const initialUrl = await Linking.getInitialURL().catch(() => null);
      if (initialUrl && isDeferredLink(initialUrl)) {
        await savePendingLink(initialUrl);
        return initialUrl;
      }
      if (Platform.OS === 'ios') {
        const clipboardLink = await consumeIosClipboardDeferredLink();
        if (clipboardLink && isDeferredLink(clipboardLink)) {
          await savePendingLink(clipboardLink);
          return clipboardLink;
        }
        return null;
      }
      if (Platform.OS !== 'android') return null;
      try {
        const link = await readAndroidInstallReferrer();
        if (!link || !isDeferredLink(link)) return null;
        await savePendingLink(link);
        return link;
      } catch {
        return null;
      }
    })();
  }
  return referrerRead;
}

/**
 * Saves a product, store, or invoice link that opened the app
 * (Universal Link / App Link) so it goes through the same sign-in-then-open
 * flow as a deferred link.
 * @param {string | null | undefined} url
 * @returns {Promise<boolean>} true when the URL is a supported deferred link
 */
export async function queueProductLink(url) {
  if (!url || !isDeferredLink(url)) return false;
  await savePendingLink(url);
  referrerRead = Promise.resolve(url);
  return true;
}

/** Alias — same queue used for invoice deferred links. */
export const queueDeferredLink = queueProductLink;

/**
 * Returns the saved deferred link and forgets it so it only opens once.
 * @returns {Promise<string | null>}
 */
export async function takePendingDeferredLink() {
  const link = await loadPendingDeferredLink();
  if (!link) return null;
  await discardPendingDeferredLink();
  return link;
}

/**
 * Product needs the shop as `vendor`, same params as Home's `openProduct`.
 * Canonical `/{id}` links omit the slug; resolve it from the product payload.
 * @param {{ slug: string | null; productId: number }} target
 */
async function productRouteParams(target) {
  const productRes = await getStorefrontProduct(target.productId).catch(() => null);
  const product =
    productRes?.product && typeof productRes.product === 'object' ? productRes.product : {};
  const slugFromProduct =
    typeof product.slug === 'string' && product.slug.trim() ? product.slug.trim() : null;
  const slug = (target.slug && String(target.slug).trim()) || slugFromProduct;
  if (!slug) return null;

  const shopRes = await getStorefrontShop(slug).catch(() => null);
  const shop = shopRes?.shop && typeof shopRes.shop === 'object' ? shopRes.shop : null;
  if (!shop?.id) return null;
  const images = Array.isArray(product.images) ? product.images : [];
  return {
    vendor: shop,
    productId: target.productId,
    shop_id: shop.id,
    product: {
      id: target.productId,
      title: product.name ?? product.title,
      uri: product.image ?? images[0],
      priceUsd: product.price,
      currency: 'NGN',
    },
  };
}

/**
 * @param {{ slug: string }} target
 * @returns {Promise<{ vendor: Record<string, unknown>; category: string } | null>}
 */
async function storeRouteParams(target) {
  const shopRes = await getStorefrontShop(target.slug).catch(() => null);
  const shop = shopRes?.shop && typeof shopRes.shop === 'object' ? shopRes.shop : null;
  if (!shop?.id && !shop?.slug) return null;
  return {
    vendor: {
      ...shop,
      slug: shop.slug || target.slug,
    },
    category: '__all__',
  };
}

/**
 * The app stack mounts or resets right before this runs, so retry until ready.
 * @param {Record<string, unknown>} params
 */
function navigateToProduct(params, attempt = 0) {
  if (!navigationRef.isReady()) {
    if (attempt < 20) setTimeout(() => navigateToProduct(params, attempt + 1), 250);
    return;
  }
  navigationRef.navigate('home', {
    screen: 'Home',
    params: { screen: 'Product', params },
  });
}

/**
 * @param {Record<string, unknown>} params
 */
function navigateToCheckout(params, attempt = 0) {
  if (!navigationRef.isReady()) {
    if (attempt < 20) setTimeout(() => navigateToCheckout(params, attempt + 1), 250);
    return;
  }
  navigationRef.navigate('home', {
    screen: 'Home',
    params: { screen: 'Cart-checkout', params },
  });
}

/**
 * @param {{ slug: string }} target
 * @returns {Promise<{ vendor: Record<string, unknown>; category: string } | null>}
 */
function navigateToVendor(params, attempt = 0) {
  if (!navigationRef.isReady()) {
    if (attempt < 20) setTimeout(() => navigateToVendor(params, attempt + 1), 250);
    return;
  }
  navigationRef.navigate('home', {
    screen: 'Home',
    params: { screen: 'Vendor', params },
  });
}

let onboardingInProgress = false;

/**
 * While a post-signup screen is open, pending links wait until that screen
 * finishes and opens the destination.
 * @param {boolean} value
 */
export function setOnboardingInProgress(value) {
  onboardingInProgress = value;
}

/**
 * @param {{ productId: number, quantity: number, inventoryId: string, variantId: string }} target
 */
async function checkoutLineFromTarget(target) {
  const data = await getStorefrontProduct(target.productId);
  const product = normalizeStorefrontProductDetail(data);
  if (!product) return null;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const selected = variants.find((variant, index) => {
    const id = String(variant?.id ?? '');
    return target.variantId === id
      || target.variantId === `${id}:${index}`
      || (target.inventoryId && target.inventoryId === id && variants.length === 1);
  }) || (target.inventoryId
    ? variants.find((variant) => String(variant?.id ?? '') === target.inventoryId)
    : null);
  const stock = Number(selected?.stock ?? product.stock) || 0;
  const quantity = stock > 0 ? Math.min(target.quantity, stock) : target.quantity;
  const variantLabel = selected?.attributes && typeof selected.attributes === 'object'
    ? Object.values(selected.attributes).map(String).filter(Boolean).join(' / ')
    : '';
  const inventoryId = Number(selected?.id ?? product.inventoryId);
  const unitPrice = Number(selected?.price ?? product.price) || 0;
  const title = String(product.name ?? product.title ?? 'Product').trim() || 'Product';
  return {
    key: Number.isFinite(inventoryId) && inventoryId > 0 ? `inv-${inventoryId}` : `product-${target.productId}`,
    title: variantLabel ? `${title} (${variantLabel})` : title,
    image: getProductImageUri(product) || '',
    unitPrice,
    qty: quantity,
    shop_id: product.shop_id ?? product.shopId ?? null,
    productId: target.productId,
    inventoryId: Number.isFinite(inventoryId) && inventoryId > 0 ? inventoryId : undefined,
    variantLabel: variantLabel || undefined,
  };
}

/**
 * Signs a signed-out shopper in with the WhatsApp magic token and keeps the
 * checkout destination for the next open.
 * @param {string} magicToken
 * @returns {Promise<{ token: string, user: Record<string, unknown> | null } | null>}
 */
export async function exchangeCheckoutMagicLink(magicToken) {
  const token = String(magicToken || '').trim();
  if (!token) return null;
  const response = await apiFetch('/api/auth/whatsapp/exchange', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok || typeof data.token !== 'string' || typeof data.redirect !== 'string') {
    throw new Error(typeof data?.error === 'string' ? data.error : 'This sign-in link is invalid, expired, or already used.');
  }
  const checkout = checkoutFromLink(data.redirect);
  if (!checkout) throw new Error('This sign-in link does not open checkout.');
  await replacePendingDeferredLink(checkout.checkoutPath);
  return { token: data.token, user: data.user && typeof data.user === 'object' ? data.user : null };
}

/**
 * Opens the WhatsApp checkout screen for a signed-in shopper.
 * @param {number} [attempt]
 */
/**
 * Signs a signed-out shopper in from a WhatsApp order link.
 * @param {string} orderToken
 * @param {boolean} vendor
 * @returns {Promise<{ token: string, user: Record<string, unknown> | null }>}
 */
export async function exchangeOrderMagicLink(orderToken, vendor) {
  const token = String(orderToken || '').trim();
  if (!token) throw new Error('This order link is invalid.');
  const response = await apiFetch('/api/auth/whatsapp/order-exchange', {
    method: 'POST',
    body: JSON.stringify({ token, as: vendor ? 'vendor' : '' }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok || typeof data.token !== 'string') {
    throw new Error(typeof data?.error === 'string' ? data.error : 'This order link is invalid or has expired.');
  }
  await replacePendingDeferredLink(`/order/${encodeURIComponent(token)}${vendor ? '?as=vendor' : ''}`);
  return { token: data.token, user: data.user && typeof data.user === 'object' ? data.user : null };
}

export async function openPendingDeferredCheckout(attempt = 0) {
  if (onboardingInProgress) return;
  try {
    const peek = await loadPendingDeferredLink();
    const pending = checkoutFromLink(peek);
    if (!pending) return;
    if (!navigationRef.isReady()) {
      if (attempt < 20) setTimeout(() => void openPendingDeferredCheckout(attempt + 1), 250);
      return;
    }
    const link = await takePendingDeferredLink();
    const target = checkoutFromLink(link);
    if (!target?.productId) return;
    const line = await checkoutLineFromTarget(target);
    if (!line) return;
    navigateToCheckout({
      checkoutSource: 'product',
      checkoutLines: [line],
    });
  } catch {
    // A failed checkout link should never block the user.
  }
}

/** Opens the saved deferred product or store, if any, on the customer Home stack. */
export async function openPendingDeferredProduct() {
  if (onboardingInProgress) return;
  try {
    const peek = await loadPendingDeferredLink();
    if (invoiceFromLink(peek) || orderFromLink(peek) || numericOrderFromLink(peek) || referralFromLink(peek) || checkoutFromLink(peek)) return;

    const link = await takePendingDeferredLink();
    if (!link) return;

    const productTarget = productFromLink(link);
    if (productTarget) {
      const params = await productRouteParams(productTarget);
      if (params) navigateToProduct(params);
      return;
    }

    const storeTarget = storeFromLink(link);
    if (storeTarget) {
      const params = await storeRouteParams(storeTarget);
      if (params) navigateToVendor(params);
    }
  } catch {
    // A failed deferred link should never block the user.
  }
}

/**
 * Opens a shared invoice request on the vendor Invoice stack (after sign-in).
 * Same deferred-link pattern as product / shop.
 * @param {number} [attempt]
 */
/**
 * Opens a signed WhatsApp order link on the Order-detail screen for the current role.
 * @param {number} [attempt]
 */
export async function openPendingDeferredOrder(attempt = 0) {
  if (onboardingInProgress) return;
  try {
    const peek = await loadPendingDeferredLink();
    const numeric = numericOrderFromLink(peek);
    if (numeric) {
      if (!navigationRef.isReady()) {
        if (attempt < 20) setTimeout(() => void openPendingDeferredOrder(attempt + 1), 250);
        return;
      }
      const link = await takePendingDeferredLink();
      const openedNumeric = numericOrderFromLink(link);
      if (openedNumeric) navigateToActivitiesScreen('Order-detail', { orderId: openedNumeric.orderId });
      return;
    }
    const target = orderFromLink(peek);
    if (!target) return;

    if (!navigationRef.isReady()) {
      if (attempt < 20) setTimeout(() => void openPendingDeferredOrder(attempt + 1), 250);
      return;
    }

    const link = await takePendingDeferredLink();
    const opened = orderFromLink(link);
    if (!opened) return;

    const response = await apiFetch(`/l/order/${encodeURIComponent(opened.orderToken)}/resolve`);
    const data = await response.json().catch(() => ({}));
    const orderId = data?.ok && data.orderId ? String(data.orderId) : '';
    if (!orderId) return;
    navigateToActivitiesScreen('Order-detail', { orderId });
  } catch {
    // A failed deferred link should never block the user.
  }
}

const KEY_REFERRAL_CODE = '@deedyte/referral_code';

/**
 * Keeps a referral code from a deferred install link and continues onboarding.
 * @returns {Promise<string | null>}
 */
export async function openPendingDeferredReferral() {
  if (onboardingInProgress) return null;
  try {
    const peek = await loadPendingDeferredLink();
    const target = referralFromLink(peek);
    if (!target) return null;
    const link = await takePendingDeferredLink();
    const opened = referralFromLink(link);
    if (!opened) return null;
    await AsyncStorage.setItem(KEY_REFERRAL_CODE, opened.referralCode).catch(() => {});
    return opened.referralCode;
  } catch {
    return null;
  }
}

export async function openPendingDeferredInvoice(attempt = 0) {
  const { INVOICES_ENABLED } = require('../features/featureFlags');
  if (!INVOICES_ENABLED) return;
  if (onboardingInProgress) return;
  try {
    const peek = await loadPendingDeferredLink();
    const target = invoiceFromLink(peek);
    if (!target) return;

    if (!navigationRef.isReady()) {
      if (attempt < 20) setTimeout(() => void openPendingDeferredInvoice(attempt + 1), 250);
      return;
    }

    const link = await takePendingDeferredLink();
    const opened = invoiceFromLink(link);
    if (!opened) return;

    try {
      const invoice = await fetchVendorInvoiceByToken(opened.shareToken);
      navigateToVendorInvoiceFromShare(opened.shareToken, {
        id: invoice?.id,
        shareToken: opened.shareToken,
        customer: {
          name: String(invoice?.customer_name ?? ''),
          phone: String(invoice?.customer_phone ?? ''),
          email: String(invoice?.customer_email ?? ''),
        },
        shippingAddress: invoice?.shipping_address ?? {},
        invoiceNo: invoice?.invoice_no,
        shopId: invoice?.shop_id,
      });
    } catch {
      navigateToVendorInvoiceFromShare(opened.shareToken, { shareToken: opened.shareToken });
    }
  } catch {
    // A failed deferred link should never block the user.
  }
}
