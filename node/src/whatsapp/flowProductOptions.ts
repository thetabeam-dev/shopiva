import { GetProductWithInventoryService } from "../services/business/product.js";
import {
  buildStorefrontProductDetail,
  type StorefrontVariantDto,
} from "../services/business/storefrontProductDto.js";
import type { InventoryRow, ProductRow } from "../models/business/product.js";

export type FlowChoice = { id: string; title: string };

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
  quantity?: unknown;
  submittedPrice?: unknown;
};

const MAX_FLOW_QUANTITY = 20;
const MAX_ATTRIBUTE_DROPDOWNS = 3;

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

function humanizeAttr(key: string): string {
  const text = key.replace(/_/g, " ").trim();
  return text ? text.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Option";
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

export function flowVariantChoices(
  variants: StorefrontVariantDto[],
  currency = "NGN",
): FlowChoice[] {
  return variants.map((variant, index) => {
    const id = variantChoiceId(variants, variant, index);
    const label = variantLabel(variant);
    const price = Number(variant.price);
    const title = Number.isFinite(price) && price > 0
      ? `${label} - ${money(currency, price)}`
      : label;
    return { id, title };
  });
}

function attributeKeys(variants: StorefrontVariantDto[]): string[] {
  const keys: string[] = [];
  for (const variant of variants) {
    for (const key of Object.keys(variant.attributes ?? {})) {
      if (key && !keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}

function purchasableVariants(variants: StorefrontVariantDto[], allowBackorder: boolean): StorefrontVariantDto[] {
  if (allowBackorder) return variants;
  return variants.filter((variant) => (Number(variant.stock) || 0) > 0);
}

function attributeChoices(variants: StorefrontVariantDto[], key: string): FlowChoice[] {
  const values: string[] = [];
  for (const variant of variants) {
    const value = String(variant.attributes?.[key] ?? "").trim();
    if (value && !values.includes(value)) values.push(value);
  }
  return values.map((value) => ({ id: value, title: value }));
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

function selectedByAttributes(
  variants: StorefrontVariantDto[],
  keys: string[],
  values: string[],
): { variant: StorefrontVariantDto; index: number } | null {
  if (!keys.length) return null;
  const matches = variants
    .map((variant, index) => ({ variant, index }))
    .filter(({ variant }) => keys.every((key, keyIndex) => String(variant.attributes?.[key] ?? "").trim() === values[keyIndex]));
  return matches.length === 1 ? matches[0]! : null;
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

function emptyAttributeState(): Record<string, unknown> {
  return {
    has_attr_1: false,
    has_attr_2: false,
    has_attr_3: false,
    has_combination: false,
    attr_1_label: "Option",
    attr_2_label: "Option",
    attr_3_label: "Option",
    attr_1_options: [{ id: "none", title: "Standard" }],
    attr_2_options: [{ id: "none", title: "Standard" }],
    attr_3_options: [{ id: "none", title: "Standard" }],
    attr_1: "none",
    attr_2: "none",
    attr_3: "none",
  };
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
  const keys = hasVariants ? attributeKeys(available.length ? available : variants) : [];
  const useAttributes = hasVariants && keys.length > 0 && keys.length <= MAX_ATTRIBUTE_DROPDOWNS;
  const stock = hasVariants
    ? Math.max(0, ...((available.length ? available : variants).map((variant) => Number(variant.stock) || 0)))
    : Number(detail.stock) || 0;
  const currency = "NGN";
  const unitPrice = Number(detail.price) || 0;
  const choices = hasVariants ? flowVariantChoices(available.length ? available : variants, currency) : [{ id: "none", title: "Standard" }];
  const attributeState = emptyAttributeState();
  if (useAttributes) {
    keys.forEach((key, index) => {
      const slot = index + 1;
      const options = attributeChoices(available.length ? available : variants, key);
      attributeState[`has_attr_${slot}`] = options.length > 0;
      attributeState[`attr_${slot}_label`] = humanizeAttr(key);
      attributeState[`attr_${slot}_options`] = options.length ? options : [{ id: "none", title: "Standard" }];
      attributeState[`attr_${slot}`] = options[0]?.id ?? "none";
    });
  } else if (hasVariants) {
    attributeState.has_combination = true;
  }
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
      ...attributeState,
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
  const keys = hasVariants ? attributeKeys(variants) : [];
  const useAttributes = hasVariants && keys.length > 0 && keys.length <= MAX_ATTRIBUTE_DROPDOWNS;
  let chosen: { variant: StorefrontVariantDto; index: number } | null = null;
  if (hasVariants) {
    const pool = available.length ? available : variants;
    const variantId = String(input.variantId ?? "").trim();
    if (variantId && variantId !== "none") {
      chosen = selectedVariant(pool, variantId);
    }
    if (!chosen && useAttributes) {
      const values = [input.attr1, input.attr2, input.attr3]
        .slice(0, keys.length)
        .map((value) => String(value ?? "").trim());
      const missing = values.some((value) => !value || value === "none");
      const submitted = values.some((value) => value && value !== "none");
      if (!missing) chosen = selectedByAttributes(pool, keys, values);
      else if (!submitted && pool.length === 1) chosen = { variant: pool[0]!, index: variants.indexOf(pool[0]!) };
      else if (submitted) return { ok: false, message: "That combination is not available. Choose another option." };
      else return { ok: false, message: "Choose every product option before continuing." };
    } else if (!chosen && pool.length === 1) {
      chosen = { variant: pool[0]!, index: variants.indexOf(pool[0]!) };
    } else if (!chosen) {
      chosen = selectedVariant(pool, variantId);
    }
    if (!chosen) return { ok: false, message: "That combination is not available. Choose another option." };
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
    variantLabel: chosen ? variantLabel(chosen.variant) : "",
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
        variant_label: selection.variantLabel || "Standard",
        quantity: String(quantity),
        unit_price: money("NGN", unitPrice),
        total_price: money("NGN", unitPrice * quantity),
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
  attributes?: { attr1?: unknown; attr2?: unknown; attr3?: unknown },
): Promise<FlowCheckoutSelection> {
  const validated = await validateFlowProductConfiguration({
    productId,
    variantId,
    quantity: quantityValue ?? "1",
    attr1: attributes?.attr1,
    attr2: attributes?.attr2,
    attr3: attributes?.attr3,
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
