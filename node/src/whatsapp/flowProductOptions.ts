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
};

const MAX_FLOW_QUANTITY = 20;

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

export function parseFlowQuantity(value: unknown, max = MAX_FLOW_QUANTITY): number {
  const quantity = Math.trunc(Number(String(value ?? "").replace(/[^\d]/g, "")));
  if (!Number.isFinite(quantity) || quantity < 1) return 1;
  return Math.min(quantity, Math.max(1, max));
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

export function flowVariantChoices(
  variants: StorefrontVariantDto[],
  currency = "NGN",
): FlowChoice[] {
  const ids = variants.map((variant) => String(variant.id));
  const uniqueInventory = new Set(ids).size === ids.length;
  return variants.map((variant, index) => {
    const id = uniqueInventory ? String(variant.id) : `${variant.id}:${index}`;
    const label = variantLabel(variant);
    const price = Number(variant.price);
    const title = Number.isFinite(price) && price > 0
      ? `${label} - ${money(currency, price)}`
      : label;
    return { id, title };
  });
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

export async function flowProductOptionsScreen(
  productId: string,
  productName: string,
  productPrice: string,
): Promise<Record<string, unknown> | null> {
  const detail = await loadFlowProductDetail(productId);
  if (!detail) return null;
  const variants = Array.isArray(detail.variants) ? detail.variants as StorefrontVariantDto[] : [];
  const hasVariants = Boolean(detail.hasVariants) && variants.length > 0;
  const stock = Number(detail.stock) || variants.reduce((sum, variant) => sum + (Number(variant.stock) || 0), 0);
  const allowBackorder = Boolean(detail.allowBackorder);
  const currency = "NGN";
  return {
    screen: "PRODUCT_OPTIONS",
    data: {
      product_id: productId,
      product_name: productName,
      product_price: productPrice,
      has_variants: hasVariants,
      variants: hasVariants ? flowVariantChoices(variants, currency) : [{ id: "none", title: "Standard" }],
      quantities: quantityChoices(stock, allowBackorder),
      variant_id: hasVariants ? flowVariantChoices(variants, currency)[0]?.id ?? "" : "none",
      quantity: "1",
    },
  };
}

export async function resolveFlowCheckoutSelection(
  productId: string,
  variantId: unknown,
  quantityValue: unknown,
  fallbackPrice: number | null,
): Promise<FlowCheckoutSelection> {
  const detail = await loadFlowProductDetail(productId);
  const variants = Array.isArray(detail?.variants) ? detail!.variants as StorefrontVariantDto[] : [];
  const hasVariants = Boolean(detail?.hasVariants) && variants.length > 0;
  const chosen = hasVariants ? selectedVariant(variants, String(variantId ?? "").trim()) : null;
  const stock = chosen
    ? Number(chosen.variant.stock) || 0
    : Number(detail?.stock) || 0;
  const allowBackorder = Boolean(detail?.allowBackorder);
  const max = !detail
    ? MAX_FLOW_QUANTITY
    : allowBackorder
      ? MAX_FLOW_QUANTITY
      : Math.max(1, Math.min(MAX_FLOW_QUANTITY, stock || 1));
  const quantity = parseFlowQuantity(quantityValue, max);
  const unitPrice = chosen
    ? Number(chosen.variant.price)
    : fallbackPrice;
  return {
    quantity,
    variantId: chosen
      ? (new Set(variants.map((variant) => String(variant.id))).size === variants.length
        ? String(chosen.variant.id)
        : `${chosen.variant.id}:${chosen.index}`)
      : "",
    inventoryId: chosen ? String(chosen.variant.id) : String(detail?.inventoryId ?? ""),
    variantLabel: chosen ? variantLabel(chosen.variant) : "",
    unitPrice: Number.isFinite(unitPrice) ? Number(unitPrice) : fallbackPrice,
    stock,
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
