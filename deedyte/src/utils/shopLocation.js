/** @param {unknown} raw */
export function parseShopLocation(raw) {
  let loc = raw;
  if (typeof loc === 'string') {
    try {
      loc = JSON.parse(loc);
    } catch {
      return null;
    }
  }
  if (!loc || typeof loc !== 'object' || Array.isArray(loc)) return null;
  return /** @type {Record<string, unknown>} */ (loc);
}

export function shopRecordHasLocation(shop) {
  const loc = parseShopLocation(shop?.location ?? shop?.Location);
  if (!loc) return false;
  return Boolean(String(loc.city ?? '').trim() && String(loc.state ?? '').trim());
}

export function shopLocationReady(_coords, city, stateName) {
  return Boolean(String(city ?? '').trim() && String(stateName ?? '').trim());
}

/**
 * Readable shop premises line for pickup (street, city, state, …).
 * @param {unknown} shopOrLocation
 */
export function formatShopPickupLabel(shopOrLocation) {
  const loc = parseShopLocation(
    shopOrLocation?.location ?? shopOrLocation?.Location ?? shopOrLocation,
  );
  if (!loc) return '';
  return [
    loc.address ?? loc.street ?? loc.street_address,
    loc.area1 ?? loc.area_1,
    loc.city,
    loc.state,
    loc.zipcode ?? loc.zip ?? loc.zip_code,
  ]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .filter((value, index, arr) => arr.indexOf(value) === index)
    .join(', ');
}

/**
 * Shape a shop location as a chat shipping/pickup card payload.
 * @param {unknown} shop
 * @returns {Record<string, unknown> | null}
 */
export function shopLocationToPickupPayload(shop) {
  if (!shopRecordHasLocation(shop)) return null;
  const loc = parseShopLocation(shop?.location ?? shop?.Location);
  if (!loc) return null;
  return {
    fulfillment: 'pickup',
    street: String(loc.address ?? loc.street ?? loc.street_address ?? '').trim(),
    area1: String(loc.area1 ?? loc.area_1 ?? '').trim(),
    area2: String(loc.area2 ?? loc.area_2 ?? '').trim(),
    city: String(loc.city ?? '').trim(),
    state: String(loc.state ?? '').trim(),
    zip: String(loc.zipcode ?? loc.zip ?? loc.zip_code ?? '').trim(),
    country: String(loc.country ?? 'Nigeria').trim() || 'Nigeria',
    label: 'Pickup at vendor',
    latitude: Number(loc.coordinates?.latitude ?? loc.latitude) || undefined,
    longitude: Number(loc.coordinates?.longitude ?? loc.longitude) || undefined,
  };
}

/** @param {unknown} shippingOrAddress */
export function isPickupFulfillment(shippingOrAddress) {
  let row = shippingOrAddress;
  if (typeof row === 'string') {
    const text = row.trim();
    if (!text.startsWith('{')) return false;
    try {
      row = JSON.parse(text);
    } catch {
      return false;
    }
  }
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  if (String(row.fulfillment ?? '').trim().toLowerCase() === 'pickup') return true;
  return String(row.label ?? '').trim().toLowerCase().includes('pickup');
}
