import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { getMessagingConfig } from "../../whatsapp/config.js";
import { isWhatsAppOptOutReply } from "../../whatsapp/inbound.js";
import { processWhatsAppWebhook } from "../../whatsapp/processor.js";
import type { WebhookPayload } from "../../whatsapp/inbound.js";

export { isWhatsAppOptOutReply };

export function verifyWhatsAppWebhookSignature(body: Buffer, signature: string | undefined, appSecret: string): boolean {
  if (!signature?.startsWith("sha256=") || !appSecret) return false;
  const supplied = Buffer.from(signature.slice(7), "hex");
  const expected = createHmac("sha256", appSecret).update(body).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function WhatsAppWebhookVerificationController(request: Request, response: Response): void {
  const mode = request.query["hub.mode"];
  const token = request.query["hub.verify_token"];
  const challenge = request.query["hub.challenge"];
  const expected = getMessagingConfig().verifyToken;
  if (mode === "subscribe" && typeof token === "string"
      && expected
      && token === expected
      && typeof challenge === "string") {
    response.status(200).type("text/plain").send(challenge);
    return;
  }
  response.sendStatus(403);
}

export async function WhatsAppWebhookController(
  request: Request,
  response: Response,
): Promise<void> {
  const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
  const signature = request.header("x-hub-signature-256");
  if (!verifyWhatsAppWebhookSignature(rawBody, signature, getMessagingConfig().appSecret)) {
    response.sendStatus(401);
    return;
  }

  let payload: WebhookPayload;
  try {
    payload = JSON.parse(rawBody.toString("utf8")) as WebhookPayload;
  } catch {
    response.sendStatus(400);
    return;
  }

  response.sendStatus(200);
  setImmediate(() => {
    processWhatsAppWebhook(payload).catch((error: unknown) => {
      console.error(JSON.stringify({
        event: "whatsapp.webhook_failed",
        error: error instanceof Error ? error.message : "processing failed",
      }));
    });
  });
}
