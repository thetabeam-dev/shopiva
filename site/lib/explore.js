"use client";

/**
 * Explore helpers
 *
 * Web port of the app's Explore feature (`ExploreBrowse`, `ExploreMap*`,
 * `Vendors` state lists): shop location helpers, recently-viewed shops, place
 * search and the saved commerce-kind filter. Shop discovery itself reuses
 * `getVendorsOnMapByCategory` (`GET /discover/vendors`).
 *
 * @module lib/explore
 */

import { API_BACKEND, getCookie } from "../reusables/shopBackendAuth";
import { EDIBLES_SECTION_ENABLED } from "./commerceKind";

// ============================================================================
// STATES (same canonical list + aliases as `deedyte/src/pages/customer/Vendors.js`)
// ============================================================================

export const NG_STATES = Object.freeze([
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno",
  "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "Federal Capital Territory",
  "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos",
  "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto",
  "Taraba", "Yobe", "Zamfara",
]);

const squash = (value) => String(value).trim().toLowerCase().replace(/\s+/g, " ");

const STATE_LOOKUP = new Map(NG_STATES.map((name) => [squash(name), name]));

const STATE_ALIASES = new Map([
  ["fct", "Federal Capital Territory"],
  ["f.c.t.", "Federal Capital Territory"],
  ["abuja", "Federal Capital Territory"],
  ["f c t", "Federal Capital Territory"],
]);

/** @param {any} vendor */
export function vendorStateRaw(vendor) {
  if (!vendor || typeof vendor !== "object") return null;
  if (vendor.state != null && String(vendor.state).trim()) return vendor.state;
  const location = vendor.location;
  if (location && typeof location === "object" && location.state != null) return location.state;
  return null;
}

/** @param {unknown} raw */
export function normalizeVendorState(raw) {
  if (raw == null) return null;
  const text = squash(raw);
  if (!text) return null;
  return (
    STATE_ALIASES.get(text) ||
    STATE_LOOKUP.get(text) ||
    STATE_LOOKUP.get(text.replace(/\s+state$/, "")) ||
    null
  );
}

/** @param {any} vendor */
export function vendorCityRaw(vendor) {
  if (!vendor || typeof vendor !== "object") return "";
  const direct = String(vendor.city ?? "").trim();
  if (direct) return direct;
  const location = vendor.location;
  if (location && typeof location === "object") return String(location.city ?? "").trim();
  return "";
}

/** @param {any} vendor */
export function vendorStateName(vendor) {
  return normalizeVendorState(vendorStateRaw(vendor));
}

// ============================================================================
// SHOP FIELDS
// ============================================================================

/** @param {any} vendor */
export const shopLogo = (vendor) => String(vendor?.logo ?? "").trim();
/** @param {any} vendor */
export const shopCover = (vendor) => String(vendor?.banner ?? "").trim();

/** "City, State" line shown under the shop name. @param {any} vendor */
export function shopPlace(vendor) {
  const city = vendorCityRaw(vendor);
  const state = vendorStateName(vendor);
  if (city && state) return `${city}, ${state}`;
  if (state) return state;
  if (city) return city;
  return String(vendor?.address ?? "").trim();
}

/** @param {any} vendor @returns {{ rating: number, count: number }} */
export function shopRating(vendor) {
  const rating = Number(
    vendor?.average_rating ?? vendor?.averageRating ?? vendor?.ratingAverage ?? vendor?.rating ?? 0,
  );
  const count = Number(vendor?.review_count ?? vendor?.reviewCount ?? vendor?.ratingCount ?? 0);
  return {
    rating: Number.isFinite(rating) && rating > 0 ? rating : 0,
    count: Number.isFinite(count) && count > 0 ? count : 0,
  };
}

/** @param {any} vendor @returns {{ lat: number, lng: number } | null} */
export function vendorCoordinate(vendor) {
  const lat = Number(vendor?.lat);
  const lng = Number(vendor?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** @param {string} value */
export function formatCategory(value) {
  return String(value)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Great-circle distance in km. @param {{lat:number,lng:number}} a @param {{lat:number,lng:number}} b */
export function distanceKm(a, b) {
  const rad = (value) => (value * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const arc =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

/**
 * Shops grouped by canonical state ("Other" when unknown), biggest first.
 * @param {any[]} shops
 * @returns {{ state: string, shops: any[] }[]}
 */
export function groupShopsByState(shops) {
  const groups = new Map();
  for (const shop of shops) {
    const state = vendorStateName(shop) || "Other";
    const list = groups.get(state) || [];
    list.push(shop);
    groups.set(state, list);
  }
  return [...groups.entries()]
    .map(([state, list]) => ({ state, shops: list }))
    .sort((a, b) => b.shops.length - a.shops.length || a.state.localeCompare(b.state));
}

// ============================================================================
// COMMERCE KIND (persisted choice)
// ============================================================================

const KIND_STORAGE_KEY = "deedyte_customer_commerce_kind";

/** @returns {"all"|"edible"|"non_edible"} */
export function readStoredCommerceKind() {
  if (!EDIBLES_SECTION_ENABLED) return "non_edible";
  if (typeof window === "undefined") return "all";
  try {
    const value = window.localStorage.getItem(KIND_STORAGE_KEY);
    return value === "edible" || value === "non_edible" ? value : "all";
  } catch {
    return "all";
  }
}

/** @param {"all"|"edible"|"non_edible"} kind */
export function storeCommerceKind(kind) {
  try {
    window.localStorage.setItem(KIND_STORAGE_KEY, kind);
  } catch {
    // keep the in-memory choice
  }
}

// ============================================================================
// RECENTLY VIEWED SHOPS (signed-in buyers)
// ============================================================================

function authHeaders() {
  const headers = { "Content-Type": "application/json" };
  const token = getCookie("customer_secret");
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * `GET /buyer/recently-viewed-shops`. Resolves to `[]` when signed out.
 * @returns {Promise<any[]>}
 */
export async function fetchRecentlyViewedShops() {
  try {
    const res = await fetch(`${API_BACKEND}/buyer/recently-viewed-shops`, {
      headers: authHeaders(),
      credentials: "include",
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data?.shops) ? data.shops : [];
  } catch {
    return [];
  }
}

/**
 * `POST /buyer/recently-viewed-shops` — best effort, ignored when signed out.
 * @param {number|string} shopId
 */
export function recordShopView(shopId) {
  const id = Number(shopId);
  if (!Number.isFinite(id) || id <= 0) return;
  fetch(`${API_BACKEND}/buyer/recently-viewed-shops`, {
    method: "POST",
    headers: authHeaders(),
    credentials: "include",
    body: JSON.stringify({ shopId: id }),
    keepalive: true,
  }).catch(() => {});
}

// ============================================================================
// PLACE SEARCH (OpenStreetMap Nominatim through `/api/geocode/search`)
// ============================================================================

/**
 * @param {string} query
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ key: string, label: string, subtitle: string, lat: number, lng: number }[]>}
 */
export async function searchPlaces(query, signal) {
  const res = await fetch(`/api/geocode/search?q=${encodeURIComponent(query)}`, { signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "Location suggestions are unavailable.");
  return Array.isArray(data?.places) ? data.places : [];
}

// ============================================================================
// AREA HAND-OFF (map "see all" → /explore/shops?area=1)
// ============================================================================

const AREA_KEY = "deedyte_explore_area_shops";

/** @param {(number|string)[]} ids */
export function storeAreaShopIds(ids) {
  try {
    window.sessionStorage.setItem(AREA_KEY, JSON.stringify(ids.map(String)));
  } catch {
    // ignore
  }
}

/** @returns {string[]} */
export function readAreaShopIds() {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(AREA_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
