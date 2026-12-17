import type { Request, Response } from "express";
import { decryptFlowRequest, encryptFlowResponse, type EncryptedFlowRequest } from "./flows.js";

type FlowAction = {
  action?: string;
  screen?: string;
  flow_token?: string;
  data?: Record<string, unknown>;
};

/**
 * Meta calls this endpoint during Flow data exchange. It is not the messages webhook.
 * Buyer delivery, address, and vendor shipping-fee screens should be handled here
 * once each Flow's screen names are confirmed in Meta.
 */
export function handleFlowDataExchange(body: FlowAction): Record<string, unknown> {
  if (body.action === "ping") return { data: { status: "active" } };
  console.info(JSON.stringify({
    event: "whatsapp.flow_exchange",
    action: body.action ?? "unknown",
    screen: body.screen ?? null,
    hasToken: Boolean(body.flow_token),
  }));
  if (body.screen) {
    return {
      screen: body.screen,
      data: {
        error_message: "This step is not connected on DeeDyte yet.",
      },
    };
  }
  return { data: { acknowledged: true } };
}

export function WhatsAppFlowDataController(request: Request, response: Response): void {
  try {
    const decrypted = decryptFlowRequest(request.body as EncryptedFlowRequest);
    const body = (decrypted.decryptedBody ?? {}) as FlowAction;
    const encrypted = encryptFlowResponse(
      handleFlowDataExchange(body),
      decrypted.aesKey,
      decrypted.initialVector,
    );
    response.status(200).type("text/plain").send(encrypted);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_exchange_failed",
      error: error instanceof Error ? error.message : "decrypt failed",
    }));
    response.sendStatus(421);
  }
}
