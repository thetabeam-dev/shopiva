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
  enabled?: boolean;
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
  attr5?: unknown;
  attr6?: unknown;
  quantity?: unknown;
  submittedPrice?: unknown;
};

const MAX_FLOW_QUANTITY = 20;
const MAX_OPTION_SLOTS = 6;
const OPTION_ORDER = ["size", "shirt_size", "shoe_size", "colour", "color", "material", "condition"];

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
  const order = ["colour", "color", "condition", "material", "shirt_size", "size"];
  const parts = Object.entries(variant.attributes ?? {})
    .sort(([left], [right]) => {
      const leftRank = order.indexOf(left);
      const rightRank = order.indexOf(right);
      return (leftRank === -1 ? order.length : leftRank) - (rightRank === -1 ? order.length : rightRank);
    })
    .map(([key, value]) => {
      const text = String(value ?? "").trim();
      return text ? `${humanizeAttr(key)}: ${text}` : "";
    })
    .filter(Boolean);
  return parts.join(" · ") || variantLabel(variant);
}

function variantCardTitle(index: number): string {
  if (index >= 0 && index < 26) return `Variant ${String.fromCharCode(65 + index)}`;
  return `Variant ${index + 1}`;
}

function priceRangeLabel(variants: StorefrontVariantDto[], fallback: number, currency = "NGN"): string {
  const prices = variants
    .map((variant) => Number(variant.price))
    .filter((price) => Number.isFinite(price) && price > 0);
  if (!prices.length) return money(currency, fallback);
  const lowest = Math.min(...prices);
  const highest = Math.max(...prices);
  return lowest === highest ? money(currency, lowest) : `${money(currency, lowest)} – ${money(currency, highest)}`;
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
  allowBackorder = false,
): FlowChoice[] {
  return variants.slice(0, 20).map((variant, index) => {
    const id = variantChoiceId(variants, variant, index);
    const parts = Object.values(variant.attributes ?? {})
      .map((value) => String(value ?? "").trim())
      .filter(Boolean);
    const price = Number(variant.price);
    const stock = Number(variant.stock) || 0;
    const features = variantFeatureLabel(variant);
    const priceText = Number.isFinite(price) && price > 0 ? money(currency, price) : "";
    const open = allowBackorder || stock > 0;
    const choice: FlowChoice = {
      id,
      title: variantCardTitle(index),
      description: clipFlowText([features, open ? stockMetadata(stock) : "Out of stock"].filter(Boolean).join(" · "), 300),
      metadata: clipFlowText(priceText || stockMetadata(open ? stock : 0), 20),
      enabled: open,
    };
    const swatch = parts.map(colorHex).find(Boolean);
    if (swatch) choice.color = swatch;
    return choice;
  });
}

function optionKeys(variants: StorefrontVariantDto[]): string[] {
  const keys: string[] = [];
  for (const variant of variants) {
    for (const key of Object.keys(variant.attributes ?? {})) {
      if (key && !keys.includes(key)) keys.push(key);
    }
  }
  return keys.sort((left, right) => {
    const leftRank = OPTION_ORDER.indexOf(left);
    const rightRank = OPTION_ORDER.indexOf(right);
    const leftOrder = leftRank === -1 ? OPTION_ORDER.length : leftRank;
    const rightOrder = rightRank === -1 ? OPTION_ORDER.length : rightRank;
    return leftOrder - rightOrder || left.localeCompare(right);
  }).slice(0, MAX_OPTION_SLOTS);
}

function attributeValue(variant: StorefrontVariantDto, key: string): string {
  return String(variant.attributes?.[key] ?? "").trim();
}

function matchesSelection(
  variant: StorefrontVariantDto,
  keys: string[],
  values: string[],
  count: number,
): boolean {
  for (let index = 0; index < count; index += 1) {
    const selected = values[index] ?? "";
    if (!selected || selected === "none") return false;
    if (attributeValue(variant, keys[index] ?? "") !== selected) return false;
  }
  return true;
}

function priceLabel(prices: number[], currency: string): string {
  const unique = [...new Set(prices.filter((price) => Number.isFinite(price) && price > 0))];
  if (!unique.length) return "";
  const lowest = Math.min(...unique);
  return unique.length === 1 ? money(currency, lowest) : `From ${money(currency, lowest)}`;
}

function optionChoices(
  variants: StorefrontVariantDto[],
  key: string,
  allowBackorder: boolean,
  currency: string,
): FlowChoice[] {
  const values: string[] = [];
  for (const variant of variants) {
    const value = attributeValue(variant, key);
    if (value && !values.includes(value)) values.push(value);
  }
  const colorKey = /colou?r/.test(key);
  return values.slice(0, 20).map((value) => {
    const matches = variants.filter((variant) => attributeValue(variant, key) === value);
    const open = allowBackorder ? matches : matches.filter((variant) => (Number(variant.stock) || 0) > 0);
    const stock = matches.reduce((sum, variant) => sum + Math.max(0, Number(variant.stock) || 0), 0);
    const choice: FlowChoice = {
      id: value,
      title: clipFlowText(value, 30),
      metadata: stockMetadata(open.length ? stock : 0),
      enabled: open.length > 0,
    };
    const priceText = priceLabel(open.map((variant) => Number(variant.price)), currency);
    if (priceText) choice.description = clipFlowText(priceText, 300);
    const swatch = colorKey ? colorHex(value) : undefined;
    if (swatch) choice.color = swatch;
    return choice;
  });
}

export function buildFlowOptionState(
  variants: StorefrontVariantDto[],
  allowBackorder: boolean,
  selected: unknown[],
  quantityValue: unknown,
  fallbackPrice: number,
  currency = "NGN",
): Record<string, unknown> {
  const keys = optionKeys(variants);
  const hasOptions = keys.length > 0;
  const values = keys.map((_, index) => String(selected[index] ?? "").trim());
  const state: Record<string, unknown> = {
    has_options: hasOptions,
    has_complete_options: !hasOptions,
    options_heading: hasOptions ? "Available Options" : "",
    options_hint: hasOptions
      ? "Choose one value for each option. The next list only shows combinations that exist."
      : "",
    price_hint: "",
    total_label: "",
  };

  for (let slot = 1; slot <= MAX_OPTION_SLOTS; slot += 1) {
    state[`has_attr_${slot}`] = false;
    state[`attr_${slot}_label`] = "Option";
    state[`attr_${slot}_options`] = [{ id: "none", title: "Choose an option", enabled: false }];
    state[`attr_${slot}`] = "";
  }

  if (!hasOptions) {
    state.quantities = quantityChoices(1, allowBackorder);
    state.quantity = "1";
    state.variant_id = "none";
    state.has_quantity = true;
    state.product_price = money(currency, fallbackPrice);
    state.stock_label = "Choose quantity to continue.";
    return state;
  }

  let matched = variants;
  let complete = true;
  keys.forEach((key, index) => {
    const slot = index + 1;
    const previousReady = index === 0 || Boolean(values[index - 1] && values[index - 1] !== "none");
    const scoped = variants.filter((variant) => matchesSelection(variant, keys, values, index));
    const choices = optionChoices(scoped.length ? scoped : [], key, allowBackorder, currency);
    const enabled = choices.filter((choice) => choice.enabled !== false);
    let current = values[index] ?? "";
    if (current && !enabled.some((choice) => choice.id === current)) current = "";
    if (!current && enabled.length === 1) current = enabled[0]!.id;
    values[index] = current;
    state[`has_attr_${slot}`] = previousReady && choices.length > 0;
    state[`attr_${slot}_label`] = clipFlowText(`Select ${humanizeAttr(key)}`, 30);
    state[`attr_${slot}_options`] = choices.length ? choices : [{ id: "none", title: "Choose an option", enabled: false }];
    state[`attr_${slot}`] = current;
    if (!current) complete = false;
    matched = scoped.filter((variant) => !current || attributeValue(variant, key) === current);
  });

  const openMatches = allowBackorder
    ? matched
    : matched.filter((variant) => (Number(variant.stock) || 0) > 0);
  const resolved = complete && openMatches.length === 1 ? openMatches[0]! : null;
  const pricePool = (openMatches.length ? openMatches : matched).map((variant) => Number(variant.price));
  const stock = resolved
    ? Math.max(0, Number(resolved.stock) || 0)
    : Math.max(0, ...((openMatches.length ? openMatches : matched).map((variant) => Number(variant.stock) || 0)), 0);
  const quantity = parseStrictFlowQuantity(quantityValue ?? "1") ?? 1;
  const safeQuantity = Math.min(quantity, Math.max(1, allowBackorder ? MAX_FLOW_QUANTITY : stock || 1));
  const unitPrice = resolved ? Number(resolved.price) : Math.min(...pricePool.filter((price) => Number.isFinite(price) && price > 0), fallbackPrice || 0);

  state.has_complete_options = Boolean(resolved);
  state.has_quantity = Boolean(resolved);
  state.variant_id = resolved ? variantChoiceId(variants, resolved, variants.indexOf(resolved)) : "none";
  state.quantities = quantityChoices(resolved ? stock : 1, allowBackorder);
  state.quantity = String(resolved ? safeQuantity : 1);
  state.product_price = resolved
    ? money(currency, Number(resolved.price) || 0)
    : priceLabel(pricePool, currency) || money(currency, fallbackPrice);
  state.price_hint = resolved
    ? `Selected price: ${money(currency, Number(resolved.price) || 0)}`
    : "The price updates after you finish choosing your options.";
  state.stock_label = resolved
    ? stockMetadata(stock)
    : "Choose your options to see availability.";
  state.total_label = resolved
    ? `Total: ${money(currency, (Number(resolved.price) || 0) * safeQuantity)}`
    : "";
  return state;
}

function purchasableVariants(variants: StorefrontVariantDto[], allowBackorder: boolean): StorefrontVariantDto[] {
  if (allowBackorder) return variants;
  return variants.filter((variant) => (Number(variant.stock) || 0) > 0);
}

function selectedByAttributes(
  variants: StorefrontVariantDto[],
  keys: string[],
  values: string[],
): { variant: StorefrontVariantDto; index: number } | null {
  if (!keys.length || values.some((value) => !value || value === "none")) return null;
  const matches = variants
    .map((variant, index) => ({ variant, index }))
    .filter(({ variant }) => keys.every((key, keyIndex) => attributeValue(variant, key) === values[keyIndex]));
  return matches.length === 1 ? matches[0]! : null;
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
  selection: {
    variantId?: unknown;
    quantity?: unknown;
  } = {},
): Promise<Record<string, unknown> | null> {
  const detail = await loadFlowProductDetail(productId);
  if (!detail) return null;
  const variants = Array.isArray(detail.variants) ? detail.variants as StorefrontVariantDto[] : [];
  const allowBackorder = Boolean(detail.allowBackorder);
  const hasVariants = variants.length > 1 || (variants.length > 0 && Boolean(detail.hasVariants));
  const currency = "NGN";
  const unitPrice = Number(detail.price) || 0;
  const choices = hasVariants
    ? flowVariantChoices(variants, currency, allowBackorder)
    : [{ id: "none", title: "Standard", enabled: true }];
  const enabledChoices = choices.filter((choice) => choice.enabled !== false);
  const requestedId = String(selection.variantId ?? "").trim();
  const selectedChoice = enabledChoices.find((choice) => choice.id === requestedId)
    ?? (enabledChoices.length === 1 ? enabledChoices[0] : undefined);
  const selectedVariantRow = selectedChoice
    ? variants.find((variant, index) => variantChoiceId(variants, variant, index) === selectedChoice.id)
    : undefined;
  const stock = selectedVariantRow
    ? Math.max(0, Number(selectedVariantRow.stock) || 0)
    : hasVariants
      ? Math.max(0, ...variants.map((variant) => Number(variant.stock) || 0))
      : Number(detail.stock) || 0;
  const selectedPrice = selectedVariantRow ? Number(selectedVariantRow.price) || unitPrice : unitPrice;
  const quantity = parseStrictFlowQuantity(selection.quantity ?? "1") ?? 1;
  const safeQuantity = Math.min(quantity, Math.max(1, allowBackorder ? MAX_FLOW_QUANTITY : stock || 1));
  const showQuantity = !hasVariants || Boolean(selectedVariantRow);
  return {
    screen: "PRODUCT_CONFIGURATION",
    data: {
      product_id: productId,
      product_name: product.product_name,
      product_price: selectedVariantRow
        ? money(currency, selectedPrice)
        : hasVariants
          ? priceRangeLabel(variants, unitPrice, currency)
          : product.product_price || money(currency, unitPrice),
      product_description: String(product.product_description ?? detail.description ?? "").trim() || "Choose quantity to continue.",
      product_image_base64: String(product.product_image_base64 ?? ""),
      stock_label: selectedVariantRow || !hasVariants
        ? (stock > 0 ? `${stock} available` : "Out of stock")
        : "Choose a variant to see the exact price.",
      error_message: errorMessage,
      has_variants: hasVariants,
      has_options: hasVariants,
      has_quantity: false,
      options_heading: hasVariants ? "Choose a variant" : "",
      options_hint: hasVariants ? "Pick color, material, and other options. The price updates for your selection." : "",
      price_hint: selectedVariantRow ? `Selected price: ${money(currency, selectedPrice)}` : "",
      total_label: "",
      variants: choices,
      quantities: quantityChoices(stock, allowBackorder),
      variant_id: selectedChoice?.id ?? "",
      quantity: String(showQuantity ? safeQuantity : 1),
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

export async function flowProductQuantityScreen(
  productId: string,
  variantId: unknown,
  quantityValue: unknown = "1",
  errorMessage = "",
): Promise<Record<string, unknown> | null> {
  const detail = await loadFlowProductDetail(productId);
  if (!detail) return null;
  const variants = Array.isArray(detail.variants) ? detail.variants as StorefrontVariantDto[] : [];
  const hasVariants = variants.length > 1 || (variants.length > 0 && Boolean(detail.hasVariants));
  const allowBackorder = Boolean(detail.allowBackorder);
  const requestedId = String(variantId ?? "").trim();
  const chosen = hasVariants ? selectedVariant(variants, requestedId) : null;
  if (hasVariants && !chosen) return null;
  const stock = chosen
    ? Math.max(0, Number(chosen.variant.stock) || 0)
    : Math.max(0, Number(detail.stock) || 0);
  const unitPrice = chosen ? Number(chosen.variant.price) || 0 : Number(detail.price) || 0;
  const quantity = parseStrictFlowQuantity(quantityValue ?? "1") ?? 1;
  const safeQuantity = Math.min(quantity, Math.max(1, allowBackorder ? MAX_FLOW_QUANTITY : stock || 1));
  return {
    screen: "SELECT_QUANTITY",
    data: {
      product_id: productId,
      product_name: String(detail.name ?? "Product"),
      variant_id: chosen ? variantChoiceId(variants, chosen.variant, chosen.index) : "none",
      variant_label: chosen ? variantFeatureLabel(chosen.variant) : "Standard",
      unit_price: money("NGN", unitPrice),
      stock_label: stock > 0 ? `${stock} available` : "Out of stock",
      error_message: errorMessage,
      quantities: quantityChoices(stock, allowBackorder),
      quantity: String(safeQuantity),
      total_label: `Total: ${money("NGN", unitPrice * safeQuantity)}`,
    },
  };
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
  const hasVariants = variants.length > 1 || (variants.length > 0 && Boolean(detail.hasVariants));
  const allowBackorder = Boolean(detail.allowBackorder);
  const available = purchasableVariants(variants, allowBackorder);
  let chosen: { variant: StorefrontVariantDto; index: number } | null = null;
  if (hasVariants) {
    const pool = available.length ? available : variants;
    const variantId = String(input.variantId ?? "").trim();
    if (variantId && variantId !== "none") {
      chosen = selectedVariant(variants, variantId);
    } else if (pool.length === 1) {
      chosen = { variant: pool[0]!, index: variants.indexOf(pool[0]!) };
    }
    if (!chosen) return { ok: false, message: "Choose a variant before continuing." };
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
        selected_options: chosen ? variantFeatureLabel(chosen.variant) : "Standard",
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
  attributes?: { attr1?: unknown; attr2?: unknown; attr3?: unknown; attr4?: unknown; attr5?: unknown; attr6?: unknown },
): Promise<FlowCheckoutSelection> {
  const validated = await validateFlowProductConfiguration({
    productId,
    variantId,
    quantity: quantityValue ?? "1",
    attr1: attributes?.attr1,
    attr2: attributes?.attr2,
    attr3: attributes?.attr3,
    attr4: attributes?.attr4,
    attr5: attributes?.attr5,
    attr6: attributes?.attr6,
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
