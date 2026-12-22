import { fetchOwnerShops, hasVendorShop } from '../api/shop';

/**
 * Where to land after a successful `signIn` thunk.
 * Gender and location are optional and can be added later from the profile.
 * @returns {'home'}
 */
export function resolvePostAuthRoute() {
  return 'home';
}

/**
 * @param {object | null | undefined} user
 * @param {{
 *   fromSignup?: boolean;
 *   preferredRole?: string | null;
 *   preAuthChoice?: string | null;
 * }} [opts]
 * @returns {Promise<'home' | 'Shop-Onboarding'>}
 */
export async function resolveInitialAppRoute(user, opts = {}) {
  const fromSignup = Boolean(opts.fromSignup);
  const wantsVendor =
    opts.preferredRole === 'vendor' || opts.preAuthChoice === 'vendor';

  // Shop creation is a signup step. Returning vendor logins always go home —
  // a missing/false has-shop response must not reopen setup for an existing shop.
  if (wantsVendor && fromSignup) {
    const attachedId = Number(
      /** @type {{ shopId?: unknown; shop?: { id?: unknown } }} */ (user)?.shopId ??
        /** @type {{ shop?: { id?: unknown } }} */ (user)?.shop?.id,
    );
    if (Number.isFinite(attachedId) && attachedId > 0) {
      // Shop already loaded onto the session at login.
    } else {
      const uid = Number(
        /** @type {{ id?: unknown; user_id?: unknown }} */ (user)?.id ??
          /** @type {{ user_id?: unknown }} */ (user)?.user_id,
      );
      const shops = Number.isFinite(uid) ? await fetchOwnerShops(uid).catch(() => []) : [];
      const ownedShop = Array.isArray(shops) && shops.length > 0;
      let hasShop = ownedShop;
      if (!hasShop) {
        try {
          hasShop = await hasVendorShop();
        } catch {
          hasShop = false;
        }
      }
      if (!hasShop) return 'Shop-Onboarding';
    }
  }

  return 'home';
}
