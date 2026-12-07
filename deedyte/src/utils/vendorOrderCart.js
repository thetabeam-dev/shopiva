import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  deleteVendorOrderLine as apiDeleteLine,
  deleteVendorOrderShop,
  fetchVendorOrder,
  patchVendorOrderLine,
  postVendorOrderLine,
} from '../api/buyer';

/** No platform minimum — customers may start purchase at any subtotal. */
export const MIN_VENDOR_ORDER_AMOUNT = 0;

/** Previous on-device cart. Never read; removed so only the database is used. */
const LEGACY_LOCAL_CART_KEY = 'deedyte.vendorOrderCart.v1';

/** Shop ids that currently have (or recently had) a vendor cart on this device. */
const VENDOR_CART_SHOP_IDS_KEY = 'deedyte.vendorCartShopIds.v1';

let legacyLocalCartCleared = false;

async function discardLegacyLocalCart() {
  if (legacyLocalCartCleared) return;
  legacyLocalCartCleared = true;
  try {
    await AsyncStorage.removeItem(LEGACY_LOCAL_CART_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * @typedef {{
 *   key: string;
 *   cartItemId?: number;
 *   shopId: number;
 *   shopName: string;
 *   shopLogo?: string | null;
 *   shopSlug?: string | null;
 *   productId: number;
 *   inventoryId?: number;
 *   variantId?: number;
 *   variantLabel?: string;
 *   title: string;
 *   image: string;
 *   unitPrice: number;
 *   qty: number;
 * }} VendorOrderLine
 */

function linesFromResponse(data) {
  return Array.isArray(data?.lines) ? data.lines : [];
}

function lineId(lineOrKey) {
  if (lineOrKey && typeof lineOrKey === 'object') {
    return Number(lineOrKey.cartItemId ?? lineOrKey.key) || 0;
  }
  return Number(lineOrKey) || 0;
}

export function lineTotal(line) {
  return Math.max(0, Number(line?.unitPrice) || 0) * Math.max(1, Number(line?.qty) || 1);
}

export function orderSubtotal(lines) {
  return (Array.isArray(lines) ? lines : []).reduce((sum, line) => sum + lineTotal(line), 0);
}

export function lineKey(line) {
  if (line?.cartItemId || (line?.key && /^\d+$/.test(String(line.key)))) {
    return String(line.cartItemId ?? line.key);
  }
  const productId = Number(line?.productId) || 0;
  const inventoryId = Number(line?.inventoryId) || 0;
  const variantId = Number(line?.variantId) || 0;
  return `${productId}:${inventoryId}:${variantId}`;
}

/** @returns {Promise<number[]>} */
async function readCachedShopIds() {
  try {
    const raw = await AsyncStorage.getItem(VENDOR_CART_SHOP_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return [
      ...new Set(
        parsed
          .map((id) => Number(id) || 0)
          .filter((id) => id > 0),
      ),
    ];
  } catch {
    return [];
  }
}

/** @param {number[]} shopIds */
async function writeCachedShopIds(shopIds) {
  const ids = [
    ...new Set(
      (Array.isArray(shopIds) ? shopIds : [])
        .map((id) => Number(id) || 0)
        .filter((id) => id > 0),
    ),
  ];
  try {
    await AsyncStorage.setItem(VENDOR_CART_SHOP_IDS_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
  return ids;
}

/** @param {number} shopId */
async function rememberVendorCartShop(shopId) {
  const sid = Number(shopId) || 0;
  if (!(sid > 0)) return;
  const existing = await readCachedShopIds();
  if (existing.includes(sid)) return;
  await writeCachedShopIds([...existing, sid]);
}

/** @param {number} shopId */
async function forgetVendorCartShop(shopId) {
  const sid = Number(shopId) || 0;
  if (!(sid > 0)) return;
  const next = (await readCachedShopIds()).filter((id) => id !== sid);
  await writeCachedShopIds(next);
}

/** @param {VendorOrderLine[]} lines */
function shopIdsFromLines(lines) {
  return [
    ...new Set(
      (Array.isArray(lines) ? lines : [])
        .map((line) => Number(line?.shopId) || 0)
        .filter((id) => id > 0),
    ),
  ];
}

/**
 * @param {number} shopId
 * @returns {Promise<VendorOrderLine[]>}
 */
export async function getVendorOrder(shopId) {
  await discardLegacyLocalCart();
  const sid = Number(shopId) || 0;
  if (!(sid > 0)) return [];
  const data = await fetchVendorOrder(sid);
  const lines = linesFromResponse(data);
  if (lines.length) await rememberVendorCartShop(sid);
  else await forgetVendorCartShop(sid);
  return lines;
}

/**
 * Load every vendor cart for the buyer.
 * Prefers GET /buyer/vendor-order (all shops). If that fails (older API),
 * falls back to per-shop fetches using shop ids remembered on this device.
 */
export async function getAllVendorOrders() {
  await discardLegacyLocalCart();

  try {
    const data = await fetchVendorOrder();
    const lines = linesFromResponse(data);
    await writeCachedShopIds(shopIdsFromLines(lines));
    return lines;
  } catch {
    /* Older backends require shopId — fan out from the local shop-id cache. */
  }

  const shopIds = await readCachedShopIds();
  if (!shopIds.length) return [];

  const chunks = await Promise.all(
    shopIds.map(async (sid) => {
      try {
        return await getVendorOrder(sid);
      } catch {
        return /** @type {VendorOrderLine[]} */ ([]);
      }
    }),
  );

  const lines = chunks.flat();
  await writeCachedShopIds(shopIdsFromLines(lines));
  return lines;
}

/**
 * @param {number} shopId
 * @param {VendorOrderLine} line
 */
export async function upsertVendorOrderLine(shopId, line) {
  await discardLegacyLocalCart();
  const sid = Number(shopId) || 0;
  if (sid < 1) throw new Error('Missing shop');
  const data = await postVendorOrderLine({
    shopId: sid,
    productId: Number(line.productId) || 0,
    inventoryId: Number(line.inventoryId) || undefined,
    qty: Math.min(99, Math.max(1, Number(line.qty) || 1)),
    unitPrice: Math.max(0, Number(line.unitPrice) || 0),
    variantLabel: line.variantLabel,
  });
  if (data && data.ok === false) {
    throw new Error(String(data.error || data.message || 'Could not save vendor cart'));
  }
  const lines = linesFromResponse(data);
  if (lines.length) await rememberVendorCartShop(sid);
  else await forgetVendorCartShop(sid);
  return lines;
}

/**
 * @param {number} shopId
 * @param {string} key
 * @param {number} qty
 */
export async function setVendorOrderQty(shopId, key, qty) {
  await discardLegacyLocalCart();
  const id = lineId(key);
  if (!(id > 0)) {
    return getVendorOrder(shopId);
  }
  const nextQty = Math.min(99, Math.max(1, Number(qty) || 1));
  const data = await patchVendorOrderLine(id, nextQty);
  const lines = linesFromResponse(data);
  const sid = Number(shopId) || 0;
  if (sid > 0) {
    if (lines.length) await rememberVendorCartShop(sid);
    else await forgetVendorCartShop(sid);
  }
  return lines;
}

/**
 * @param {number} shopId
 * @param {string} key
 */
export async function removeVendorOrderLine(shopId, key) {
  await discardLegacyLocalCart();
  const id = lineId(key);
  if (!(id > 0)) {
    return getVendorOrder(shopId);
  }
  const data = await apiDeleteLine(id);
  const lines = linesFromResponse(data);
  const sid = Number(shopId) || 0;
  if (sid > 0) {
    if (lines.length) await rememberVendorCartShop(sid);
    else await forgetVendorCartShop(sid);
  }
  return lines;
}

export async function clearVendorOrder(shopId) {
  await discardLegacyLocalCart();
  const sid = Number(shopId) || 0;
  if (!(sid > 0)) return [];
  const data = await deleteVendorOrderShop(sid);
  await forgetVendorCartShop(sid);
  return linesFromResponse(data);
}
