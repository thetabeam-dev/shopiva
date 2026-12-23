/** Shared create-product form helpers, aligned with the mobile Add Product screen. */

export const GENDER_OPTIONS = ["male", "female", "unisex"];
export const MAX_PRODUCT_MEDIA = 6;
export const ADD_PRODUCT_DRAFT_KEY = "deedyte_add_product_draft";

export function addProductDraftKey(userId) {
  return `${ADD_PRODUCT_DRAFT_KEY}:${userId}`;
}

export function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

export function normalizeStoredSpecifications(raw) {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

export function normalizeVariantRecord(rawVariant, index) {
  const details = Array.isArray(rawVariant?.details)
    ? rawVariant.details
        .filter(Boolean)
        .map((detail) => ({
          label: String(detail?.label ?? "").trim(),
          value: String(detail?.value ?? "").trim(),
        }))
        .filter((detail) => detail.label && detail.value)
    : [];
  const stockValue = Number(rawVariant?.stock ?? rawVariant?.quantity ?? 0);

  return {
    id: String(rawVariant?.id ?? `saved-variant-${index}`),
    details,
    stock: Number.isFinite(stockValue) ? stockValue : 0,
  };
}

const PRICE_STOCK_LABELS = new Set(["price", "stock", "quantity", "qty"]);

export function variantPriceNumber(variant) {
  const details = Array.isArray(variant?.details) ? variant.details : [];
  const priceLine = details.find(
    (detail) => String(detail?.label ?? "").trim().toLowerCase() === "price",
  );
  const numeric = Number(
    String(priceLine?.value ?? "")
      .replace(/[^\d.]/g, "")
      .replace(/\.(?=.*\.)/g, ""),
  );
  return Number.isFinite(numeric) ? numeric : NaN;
}

function optionalVariantSignature(variant) {
  const details = Array.isArray(variant?.details) ? variant.details : [];
  return details
    .filter((detail) => {
      const label = String(detail?.label ?? "").trim().toLowerCase();
      const value = String(detail?.value ?? "").trim();
      return Boolean(label) && Boolean(value) && !PRICE_STOCK_LABELS.has(label);
    })
    .map((detail) => {
      const label = String(detail.label).trim().toLowerCase();
      const value = String(detail.value).trim().toLowerCase();
      return `${label}=${value}`;
    })
    .sort()
    .join("|");
}

export function variantListIssue(variants) {
  if (!Array.isArray(variants) || variants.length <= 1) return "";
  const prices = variants.map(variantPriceNumber);
  if (prices.some((price) => !Number.isFinite(price) || price <= 0)) {
    return "Each variant must have a price greater than 0.";
  }
  if (new Set(prices.map((price) => String(price))).size !== prices.length) {
    return "Each variant must have a different price.";
  }
  const signatures = variants.map(optionalVariantSignature).filter(Boolean);
  if (new Set(signatures).size !== signatures.length) {
    return "Variants that include an optional option must differ in at least one of those options, such as color, size, or material.";
  }
  return "";
}

export function newBulkTier(minQty = 2) {
  return {
    id: `tier_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    minQty: String(minQty),
    unitPrice: "",
  };
}

export function tierQtyTooLow(tier) {
  const digits = String(tier?.minQty ?? "").replace(/[^\d]/g, "");
  return digits !== "" && Number(digits) < 2;
}

/** Form tiers use unitPrice; older drafts may still have totalPrice. */
export function resolveBulkUnitPrice(tier) {
  const qty = Number(String(tier?.minQty ?? "").replace(/[^\d]/g, ""));
  const unit = Number(String(tier?.unitPrice ?? "").replace(/[^\d.]/g, ""));
  if (Number.isFinite(unit) && unit > 0) return unit;
  const total = Number(String(tier?.totalPrice ?? "").replace(/[^\d.]/g, ""));
  if (Number.isFinite(total) && total > 0 && Number.isFinite(qty) && qty > 0) {
    return total / qty;
  }
  return NaN;
}

export function normalizeBulkFormTier(tier, index = 0) {
  const minQty = String(tier?.minQty ?? tier?.minQuantity ?? "");
  const qty = Number(String(minQty).replace(/[^\d]/g, ""));
  let unitPrice = String(tier?.unitPrice ?? "").trim();
  if (!unitPrice && tier?.totalPrice != null && qty > 0) {
    const total = Number(String(tier.totalPrice).replace(/[^\d.]/g, ""));
    if (Number.isFinite(total) && total > 0) {
      unitPrice = String(Math.round((total / qty) * 100) / 100);
    }
  }
  return {
    id: tier?.id || `tier_${Date.now()}_${index}`,
    minQty,
    unitPrice,
  };
}

export function bulkDiscountIssue(enabled, tiers) {
  if (!enabled) return "";
  const parsed = tiers.map((tier) => ({
    minQty: Number(String(tier.minQty).replace(/[^\d]/g, "")),
    unitPrice: resolveBulkUnitPrice(tier),
  }));
  if (parsed.some((tier) => !Number.isFinite(tier.minQty) || tier.minQty < 2)) {
    return "Bulk purchase must start from 2.";
  }
  if (parsed.some((tier) => !Number.isFinite(tier.unitPrice) || tier.unitPrice <= 0)) {
    return "Each bulk tier needs a discounted price per item greater than 0.";
  }
  const quantities = parsed.map((tier) => tier.minQty);
  if (new Set(quantities).size !== quantities.length) {
    return "Bulk tiers must use different minimum quantities.";
  }
  const ordered = [...parsed].sort((a, b) => a.minQty - b.minQty);
  for (let i = 1; i < ordered.length; i += 1) {
    if (ordered[i].unitPrice >= ordered[i - 1].unitPrice) {
      return "A higher quantity tier must cost less per item than the tier below it.";
    }
  }
  return "";
}

export function formatBulkNaira(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return "";
  return `₦${Math.round(value).toLocaleString("en-NG")}`;
}

export function newGeneratedProductId() {
  return `prod_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
