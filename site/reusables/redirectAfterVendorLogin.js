/**
 * Post-login navigation targets for vendors/customers.
 * Returns path + shop payload so callers can dispatch Redux then router.replace (state survives).
 */

import {
  parseShopsList,
  pickDefaultShopFromList,
} from "../lib/entrepreneurDefaultShop";
import { getShopsByOwner } from "../lib/productApi";

const AUTH_URL = "/api/user/authorization";

/** Where a general login lands when the user came from nowhere in particular and owns a shop */
const SHOP_OWNER_HOME_PATH = "/entrepreneur";

/** Where a general login lands for accounts that do not own a shop */
const NO_SHOP_HOME_PATH = "/";

/**
 * Role-free login navigation (mirrors the mobile app): check whether the account
 * owns a shop. Shop owners return to the page they came from (`next`, default
 * dashboard); everyone else lands on the index page.
 * @param {{ next?: string }} [options] - Safe in-app path the user came from
 * @returns {Promise<{ path: string, hasShop: boolean | null, shop: object | null }>}
 */
export async function resolveLoginNavigation({ next = "" } = {}) {
  const nav = await resolvePostLoginNavigation("entrepreneur");

  if (nav.hasShop === true) {
    return { ...nav, path: next || SHOP_OWNER_HOME_PATH };
  }
  if (nav.hasShop === false) {
    return { path: NO_SHOP_HOME_PATH, hasShop: false, shop: null };
  }
  // Shop check unavailable: keep the user where they were headed
  return { path: next || NO_SHOP_HOME_PATH, hasShop: null, shop: null };
}

/**
 * @param {"entrepreneur"|"customer"} role
 * @returns {Promise<{ path: string, hasShop: boolean | null, shop: object | null }>}
 *   hasShop/shop are only meaningful for entrepreneur; customer gets hasShop null, shop null.
 */
export async function resolvePostLoginNavigation(role) {
  if (role === "customer") {
    return { path: "/", hasShop: null, shop: null };
  }

  try {
    const res = await fetch(AUTH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ role: "entrepreneur", checkShop: true }),
    });
    const data = await res.json();

    if (res.ok && data.bool && data.hasShop === false) {
      return { path: "/entrepreneur/shop", hasShop: false, shop: null };
    }

    if (res.ok && data.bool && data.hasShop === true) {
      try {
        const ownerId = data.id ?? data.data?.id;
        let shops = [];
        if (ownerId != null) {
          try {
            const ownerRes = await getShopsByOwner(ownerId);
            shops = parseShopsList(ownerRes);
          } catch {
            shops = [];
          }
        }
        if (shops.length === 0) {
          const sres = await fetch("/api/shop/my-shops", { credentials: "include" });
          const sjson = await sres.json().catch(() => ({}));
          shops = parseShopsList(sjson);
        }
        let shop = pickDefaultShopFromList(shops);
        if (!shop) {
          const dres = await fetch("/api/shop/details", { credentials: "include" });
          const djson = await dres.json().catch(() => ({}));
          shop = dres.ok ? djson.shop ?? null : null;
        }
        return { path: "/entrepreneur", hasShop: true, shop };
      } catch {
        return { path: "/entrepreneur", hasShop: true, shop: null };
      }
    }
  } catch (e) {
    console.error("Post-login shop check:", e);
  }

  return { path: "/entrepreneur", hasShop: null, shop: null };
}
