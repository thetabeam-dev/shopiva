import type { Request, Response } from "express";
import {
  flowProductConfigurationScreen,
  loadFlowProductDetail,
  validateFlowProductConfiguration,
} from "../whatsapp/flowProductOptions.js";

export async function GetWhatsAppProductConfigurationController(req: Request, res: Response): Promise<void> {
  const productId = String(req.params.productId ?? "").trim();
  const detail = await loadFlowProductDetail(productId);
  if (!detail) {
    res.status(404).json({ ok: false, error: "Product not found." });
    return;
  }
  const screen = await flowProductConfigurationScreen(productId, {
    product_name: String(detail.name ?? "Product"),
    product_price: "",
    product_description: String(detail.description ?? ""),
  });
  res.status(200).json({
    ok: true,
    product: detail,
    configuration: screen?.data ?? null,
  });
}

export async function ValidateWhatsAppProductConfigurationController(req: Request, res: Response): Promise<void> {
  const productId = String(req.body?.product_id ?? req.body?.productId ?? "").trim();
  const validated = await validateFlowProductConfiguration({
    productId,
    variantId: req.body?.variant_id ?? req.body?.variantId,
    attr1: req.body?.attr_1 ?? req.body?.size,
    attr2: req.body?.attr_2 ?? req.body?.colour ?? req.body?.color,
    attr3: req.body?.attr_3,
    attr4: req.body?.attr_4,
    attr5: req.body?.attr_5,
    attr6: req.body?.attr_6,
    quantity: req.body?.quantity,
    submittedPrice: req.body?.unit_price ?? req.body?.price,
  });
  if (!validated.ok) {
    res.status(400).json({ ok: false, error: validated.message });
    return;
  }
  res.status(200).json({
    ok: true,
    product_id: productId,
    variant_id: validated.selection.variantId || null,
    inventory_id: validated.selection.inventoryId || null,
    variant_label: validated.selection.variantLabel || null,
    quantity: validated.selection.quantity,
    unit_price: validated.selection.unitPrice,
    total_price: validated.selection.totalPrice,
    stock: validated.selection.stock,
  });
}
