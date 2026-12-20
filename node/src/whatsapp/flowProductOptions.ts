import { GetProductWithInventoryService } from "../services/business/product.js";
import {
  buildStorefrontProductDetail,
  type StorefrontVariantDto,
} from "../services/business/storefrontProductDto.js";
import type { InventoryRow, ProductRow } from "../models/business/product.js";

export type FlowChoice = {
  id: string;
  title: string;
  description?: string;
  metadata?: string;
  color?: string;
};

export type FlowCheckoutSelection = {
  quantity: number;
  variantId: string;
  inventoryId: string;
  variantLabel: string;
  unitPrice: number | null;
  stock: number;
  totalPrice: number | null;
};

export type FlowConfigurationInput = {
  productId: string;
  variantId?: unknown;
  attr1?: unknown;
  attr2?: unknown;
  attr3?: unknown;
  attr4?: unknown;
  quantity?: unknown;
  submittedPrice?: unknown;
};

const MAX_FLOW_QUANTITY = 20;

const COLOR_HEX: Record<string, string> = {
  black: "#111111",
  white: "#F5F5F5",
  red: "#C62828",
  blue: "#1565C0",
  green: "#2E7D32",
  yellow: "#F9A825",
  orange: "#EF6C00",
  purple: "#6A1B9A",
  pink: "#D81B60",
  brown: "#6D4C41",
  grey: "#757575",
  gray: "#757575",
  beige: "#D7CCC8",
  gold: "#C9A227",
  silver: "#B0BEC5",
  navy: "#1A237E",
};

function money(currency: string, price: number): string {
  const amount = price.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return `${currency || "NGN"} ${amount}`;
}

function variantLabel(variant: StorefrontVariantDto): string {
  const parts = Object.values(variant.attributes ?? {})
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  return parts.join(" / ") || "Option";
}

function variantFeatureLabel(variant: StorefrontVariantDto): string {
  const parts = Object.entries(variant.attributes ?? {})
    .map(([key, value]) => {
      const text = String(value ?? "").trim();
      return text ? `${humanizeAttr(key)}: ${text}` : "";
    })
    .filter(Boolean);
  return parts.join(" · ") || variantLabel(variant);
}

function humanizeAttr(key: string): string {
  const text = key.replace(/_/g, " ").trim();
  const label = text ? text.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Option";
  return clipFlowText(label, 30);
}

function clipFlowText(value: string, max: number): string {
  const text = value.trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function stockMetadata(stock: number): string {
  return clipFlowText(stock > 0 ? `${stock} available` : "Out of stock", 20);
}

export function parseFlowQuantity(value: unknown, max = MAX_FLOW_QUANTITY): number {
  const strict = parseStrictFlowQuantity(value);
  if (strict == null) return 1;
  return Math.min(strict, Math.max(1, max));
}

export function parseStrictFlowQuantity(value: unknown): number | null {
  const raw = String(value ?? "").trim();
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const quantity = Number(raw);
  return Number.isInteger(quantity) && quantity >= 1 ? quantity : null;
}

export function quantityChoices(stock: number, allowBackorder = false): FlowChoice[] {
  const available = Math.max(0, Math.trunc(Number(stock) || 0));
  const max = allowBackorder
    ? MAX_FLOW_QUANTITY
    : Math.max(1, Math.min(MAX_FLOW_QUANTITY, available || 1));
  return Array.from({ length: max }, (_, index) => {
    const quantity = String(index + 1);
    return { id: quantity, title: quantity };
  });
}

function variantChoiceId(variants: StorefrontVariantDto[], variant: StorefrontVariantDto, index: number): string {
  const ids = variants.map((item) => String(item.id));
  return new Set(ids).size === ids.length ? String(variant.id) : `${variant.id}:${index}`;
}

function colorHex(value: string): string | undefined {
  return COLOR_HEX[value.trim().toLowerCase()];
}

export function flowVariantChoices(
  variants: StorefrontVariantDto[],
  currency = "NGN",
): FlowChoice[] {
  return variants.map((variant, index) => {
    const id = variantChoiceId(variants, variant, index);
    const parts = Object.values(variant.attributes ?? {})
      .map((value) => String(value ?? "").trim())
      .filter(Boolean);
    const price = Number(variant.price);
    const stock = Number(variant.stock) || 0;
    const label = variantLabel(variant);
    const features = variantFeatureLabel(variant);
    const priceText = Number.isFinite(price) && price > 0 ? money(currency, price) : "";
    const choice: FlowChoice = {
      id,
      title: clipFlowText(label, 30),
      description: clipFlowText([features, priceText].filter(Boolean).join(" · "), 300),
      metadata: stockMetadata(stock),
    };
    const swatch = parts.map(colorHex).find(Boolean);
    if (swatch) choice.color = swatch;
    return choice;
  }).slice(0, 20);
}

function purchasableVariants(variants: StorefrontVariantDto[], allowBackorder: boolean): StorefrontVariantDto[] {
  if (allowBackorder) return variants;
  return variants.filter((variant) => (Number(variant.stock) || 0) > 0);
}

function selectedVariant(
  variants: StorefrontVariantDto[],
  variantId: string,
): { variant: StorefrontVariantDto; index: number } | null {
  if (!variants.length) return null;
  const exact = variants.findIndex((variant, index) => {
    const id = String(variant.id);
    return variantId === id || variantId === `${id}:${index}`;
  });
  if (exact >= 0) return { variant: variants[exact]!, index: exact };
  return null;
}

export async function loadFlowProductDetail(productId: string): Promise<Record<string, unknown> | null> {
  const id = Number(productId);
  if (!Number.isInteger(id) || id <= 0) return null;
  try {
    const data = await GetProductWithInventoryService(id);
    const product = data.product as ProductRow;
    if (!product?.is_published || product.status !== "active") return null;
    return buildStorefrontProductDetail(product, data.inventory as InventoryRow[]);
  } catch {
    return null;
  }
}

export async function flowProductConfigurationScreen(
  productId: string,
  product: {
    product_name: string;
    product_price: string;
    product_description?: string;
    product_image_base64?: string;
  },
  errorMessage = "",
): Promise<Record<string, unknown> | null> {
  const detail = await loadFlowProductDetail(productId);
  if (!detail) return null;
  const variants = Array.isArray(detail.variants) ? detail.variants as StorefrontVariantDto[] : [];
  const allowBackorder = Boolean(detail.allowBackorder);
  const available = purchasableVariants(variants, allowBackorder);
  const hasVariants = Boolean(detail.hasVariants) && variants.length > 0;
  const stock = hasVariants
    ? Math.max(0, ...((available.length ? available : variants).map((variant) => Number(variant.stock) || 0)))
    : Number(detail.stock) || 0;
  const currency = "NGN";
  const unitPrice = Number(detail.price) || 0;
  const choices = hasVariants ? flowVariantChoices(available.length ? available : variants, currency) : [{ id: "none", title: "Standard" }];
  return {
    screen: "PRODUCT_CONFIGURATION",
    data: {
      product_id: productId,
      product_name: product.product_name,
      product_price: product.product_price || money(currency, unitPrice),
      product_description: String(product.product_description ?? detail.description ?? "").trim() || "Choose quantity to continue.",
      product_image_base64: String(product.product_image_base64 ?? ""),
      stock_label: stock > 0 ? `${stock} available` : "Out of stock",
      error_message: errorMessage,
      has_variants: hasVariants,
      variants: choices,
      quantities: quantityChoices(stock, allowBackorder),
      variant_id: hasVariants ? choices[0]?.id ?? "" : "none",
      quantity: "1",
    },
  };
}

export async function flowProductOptionsScreen(
  productId: string,
  productName: string,
  productPrice: string,
): Promise<Record<string, unknown> | null> {
  return flowProductConfigurationScreen(productId, {
    product_name: productName,
    product_price: productPrice,
  });
}

export async function validateFlowProductConfiguration(
  input: FlowConfigurationInput,
): Promise<
  | { ok: true; selection: FlowCheckoutSelection; confirmation: Record<string, unknown> }
  | { ok: false; message: string; detailMissing?: boolean }
> {
  const detail = await loadFlowProductDetail(input.productId);
  if (!detail) return { ok: false, message: "That product is no longer available.", detailMissing: true };
  const variants = Array.isArray(detail.variants) ? detail.variants as StorefrontVariantDto[] : [];
  const hasVariants = Boolean(detail.hasVariants) && variants.length > 0;
  const allowBackorder = Boolean(detail.allowBackorder);
  const available = purchasableVariants(variants, allowBackorder);
  let chosen: { variant: StorefrontVariantDto; index: number } | null = null;
  if (hasVariants) {
    const pool = available.length ? available : variants;
    const variantId = String(input.variantId ?? "").trim();
    if (variantId && variantId !== "none") {
      chosen = selectedVariant(pool, variantId);
    } else if (pool.length === 1) {
      chosen = { variant: pool[0]!, index: variants.indexOf(pool[0]!) };
    }
    if (!chosen) return { ok: false, message: "Choose one complete variant before continuing." };
    if (!allowBackorder && (Number(chosen.variant.stock) || 0) < 1) {
      return { ok: false, message: "That option is out of stock. Choose another option." };
    }
  }
  const quantity = parseStrictFlowQuantity(input.quantity ?? "1");
  if (quantity == null) return { ok: false, message: "Enter a whole quantity of at least 1." };
  const stock = chosen ? Number(chosen.variant.stock) || 0 : Number(detail.stock) || 0;
  if (!allowBackorder && quantity > stock) {
    return { ok: false, message: `Only ${stock} unit${stock === 1 ? "" : "s"} available for this selection.` };
  }
  if (quantity > MAX_FLOW_QUANTITY) {
    return { ok: false, message: `You can buy up to ${MAX_FLOW_QUANTITY} units in this checkout.` };
  }
  const unitPrice = chosen ? Number(chosen.variant.price) : Number(detail.price);
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    return { ok: false, message: "This product does not have a valid price." };
  }
  const variantId = chosen ? variantChoiceId(variants, chosen.variant, chosen.index) : "";
  const selection: FlowCheckoutSelection = {
    quantity,
    variantId,
    inventoryId: chosen ? String(chosen.variant.id) : String(detail.inventoryId ?? ""),
    variantLabel: chosen ? variantFeatureLabel(chosen.variant) : "",
    unitPrice,
    stock,
    totalPrice: unitPrice * quantity,
  };
  return {
    ok: true,
    selection,
    confirmation: {
      screen: "PRODUCT_CONFIRMATION",
      data: {
        product_id: input.productId,
        product_name: String(detail.name ?? "Product"),
        variant_id: variantId || "none",
        variant_label: chosen ? variantFeatureLabel(chosen.variant) : "Standard",
        quantity: String(quantity),
        unit_price: money("NGN", unitPrice),
        total_price: money("NGN", unitPrice * quantity),
        quantity_label: `Quantity: ${quantity}`,
        unit_price_label: `Unit price: ${money("NGN", unitPrice)}`,
        total_price_label: `Total: ${money("NGN", unitPrice * quantity)}`,
        stock_label: `${stock} available`,
      },
    },
  };
}

export async function resolveFlowCheckoutSelection(
  productId: string,
  variantId: unknown,
  quantityValue: unknown,
  fallbackPrice: number | null,
  attributes?: { attr1?: unknown; attr2?: unknown; attr3?: unknown; attr4?: unknown },
): Promise<FlowCheckoutSelection> {
  const validated = await validateFlowProductConfiguration({
    productId,
    variantId,
    quantity: quantityValue ?? "1",
    attr1: attributes?.attr1,
    attr2: attributes?.attr2,
    attr3: attributes?.attr3,
    attr4: attributes?.attr4,
  });
  if (validated.ok) return validated.selection;
  const quantity = parseStrictFlowQuantity(quantityValue ?? "1") ?? 1;
  return {
    quantity,
    variantId: "",
    inventoryId: "",
    variantLabel: "",
    unitPrice: fallbackPrice,
    stock: 0,
    totalPrice: fallbackPrice != null ? fallbackPrice * quantity : null,
  };
}

export function checkoutSelectionQuery(selection: {
  quantity?: number;
  variantId?: string;
  inventoryId?: string;
}): string {
  const params = new URLSearchParams();
  if (selection.quantity && selection.quantity > 1) params.set("qty", String(selection.quantity));
  else if (selection.quantity === 1) params.set("qty", "1");
  if (selection.inventoryId) params.set("inventory", selection.inventoryId);
  if (selection.variantId) params.set("variant", selection.variantId);
  const query = params.toString();
  return query ? `&${query}` : "";
}
