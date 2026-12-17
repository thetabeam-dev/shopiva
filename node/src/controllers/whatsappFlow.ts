import type { Request, Response } from "express";
import { normalizeWhatsAppPhone } from "../services/whatsapp.js";
import { sendWhatsAppMessage } from "../whatsapp/client.js";

type FlowBody = {
  to?: unknown;
  flowId?: unknown;
  body?: unknown;
  cta?: unknown;
  token?: unknown;
  action?: unknown;
  screen?: unknown;
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Opens a published WhatsApp Flow for one recipient. No login required. */
export async function SendWhatsAppFlowController(request: Request, response: Response): Promise<void> {
  const input = (request.body ?? {}) as FlowBody;
  const to = normalizeWhatsAppPhone(input.to);
  const flowId = text(input.flowId);
  const body = text(input.body);
  const cta = text(input.cta);
  const token = text(input.token);
  const action = text(input.action) || "navigate";
  const screen = text(input.screen);

  if (!to || !flowId || !body || !cta || !token || (action !== "navigate" && action !== "data_exchange")) {
    response.status(400).json({
      ok: false,
      error: {
        code: "INVALID_FLOW_REQUEST",
        message: "Required: to, flowId, body, cta, and token. action must be navigate or data_exchange.",
      },
    });
    return;
  }
  if (action === "navigate" && !screen) {
    response.status(400).json({
      ok: false,
      error: {
        code: "MISSING_SCREEN",
        message: "screen is required when action is navigate.",
      },
    });
    return;
  }

  try {
    const messageId = await sendWhatsAppMessage(to, {
      kind: "flow",
      body,
      flowId,
      cta,
      token,
      action,
      ...(screen ? { screen } : {}),
    });
    response.status(200).json({ ok: true, messageId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to send the WhatsApp Flow.";
    console.error(JSON.stringify({ event: "whatsapp.flow_send_failed", error: message }));
    response.status(502).json({
      ok: false,
      error: { code: "FLOW_SEND_FAILED", message },
    });
  }
}
