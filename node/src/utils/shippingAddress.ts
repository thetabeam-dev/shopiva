/** Persist checkout address as JSON text. area_2 and zipcode may be empty. */
export function persistShippingAddress(value: unknown): string {
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    const fulfillmentRaw = String(row.fulfillment ?? "").trim().toLowerCase();
    const fulfillment =
      fulfillmentRaw === "pickup" || fulfillmentRaw === "delivery"
        ? fulfillmentRaw
        : undefined;
    return JSON.stringify({
      state: String(row.state ?? "").trim(),
      city: String(row.city ?? "").trim(),
      street_address: String(row.street_address ?? row.street ?? "").trim(),
      area_1: String(row.area_1 ?? row.area1 ?? "").trim(),
      area_2: String(row.area_2 ?? row.area2 ?? "").trim(),
      zipcode: String(row.zipcode ?? row.zip ?? "").trim(),
      ...(fulfillment ? { fulfillment } : {}),
      ...(String(row.label ?? "").trim()
        ? { label: String(row.label).trim() }
        : {}),
    });
  }
  return String(value ?? "");
}

/** Buyer chose pickup at the vendor shop (stored on shipping_address JSON). */
export function isPickupShippingAddress(value: unknown): boolean {
  let row: Record<string, unknown> | null = null;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    row = value as Record<string, unknown>;
  } else {
    const text = String(value ?? "").trim();
    if (!text.startsWith("{")) return false;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        row = parsed as Record<string, unknown>;
      }
    } catch {
      return false;
    }
  }
  if (!row) return false;
  if (String(row.fulfillment ?? "").trim().toLowerCase() === "pickup") return true;
  return String(row.label ?? "").trim().toLowerCase().includes("pickup");
}
