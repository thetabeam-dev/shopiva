import type { Request, Response } from "express";
import { sendWhatsAppMessage } from "../whatsapp/client.js";
import { findProduct } from "../whatsapp/data.js";
import { getMessagingConfig } from "../whatsapp/config.js";
import { shippingCheckoutReply } from "../whatsapp/replies.js";
import { confirmShippingFee } from "../whatsapp/shipping.js";
import { authenticatedWhatsAppUrl } from "../services/whatsappMagicLink.js";

/** Vendor confirms the shipping fee for a WhatsApp delivery request they own. */
export async function ConfirmWhatsAppShippingFeeController(
  request: Request,
  response: Response,
): Promise<void> {
  const vendorId = String(request.user?.id ?? "");
  const sessionId = typeof request.body?.sessionId === "string" ? request.body.sessionId.trim() : "";
  const fee = Number(request.body?.fee);
  if (!vendorId || !sessionId) {
    response.status(400).json({ ok: false, error: "A session and signed-in vendor are required." });
    return;
  }
  const result = confirmShippingFee(sessionId, vendorId, fee);
  if (!result.ok) {
    response.status(403).json({ ok: false, error: result.reason });
    return;
  }
  const product = await findProduct(result.request.productId);
  if (!product || result.request.shippingFee == null) {
    response.status(409).json({ ok: false, error: "That product is no longer available." });
    return;
  }
  const messages = shippingCheckoutReply(
    product,
    result.request.shippingFee,
    result.total,
    getMessagingConfig().siteOrigin,
    {
      name: result.request.recipientName,
      street: result.request.address,
      addressLine2: result.request.addressLine2,
      addressLine3: result.request.addressLine3,
      city: result.request.city,
      state: result.request.state,
    },
  );
  try {
    for (const message of messages) {
      const outbound = message.kind === "cta"
        ? { ...message, url: await authenticatedWhatsAppUrl(result.request.phone, message.url) }
        : message;
      await sendWhatsAppMessage(result.request.phone, outbound);
    }
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.checkout_link_failed",
      error: error instanceof Error ? error.message : "send failed",
    }));
    response.status(502).json({ ok: false, error: "The fee was saved, but the buyer could not be notified." });
    return;
  }
  response.status(200).json({ ok: true, total: result.total });
}
