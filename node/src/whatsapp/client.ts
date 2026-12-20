import { getMessagingConfig, missingMessagingSettings, type WhatsAppMessagingConfig } from "./config.js";

export type OutboundButton = { id: string; title: string };
export type OutboundRow = { id: string; title: string; description?: string };

export type OutboundMessage =
  | { kind: "text"; body: string }
  | { kind: "buttons"; body: string; buttons: OutboundButton[] }
  | { kind: "list"; body: string; button: string; rows: OutboundRow[] }
  | { kind: "image"; link: string; caption?: string }
  | { kind: "cta"; body: string; url: string; title: string; imageUrl?: string; imageId?: string }
  | { kind: "template"; name: string; language: string; bodyParams?: string[] }
  | {
      kind: "flow";
      body: string;
      flowId: string;
      cta: string;
      token: string;
      action: "navigate" | "data_exchange";
      screen?: string;
      media?: string;
      data?: Record<string, unknown>;
    }
  | {
      kind: "carousel";
      body: string;
      cards: Array<{ body: string; imageUrl: string; url: string; button: string }>;
    };

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

function payloadFor(to: string, message: OutboundMessage): Record<string, unknown> {
  const base = /^\d{8,15}$/.test(to)
    ? { messaging_product: "whatsapp", recipient_type: "individual", to }
    : { messaging_product: "whatsapp", recipient_type: "individual", recipient: to };
  if (message.kind === "text") {
    return { ...base, type: "text", text: { preview_url: false, body: message.body } };
  }
  if (message.kind === "image") {
    return {
      ...base,
      type: "image",
      image: message.caption
        ? { link: message.link, caption: message.caption }
        : { link: message.link },
    };
  }
  if (message.kind === "buttons") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: message.body },
        action: {
          buttons: message.buttons.slice(0, 3).map((button) => ({
            type: "reply",
            reply: { id: button.id.slice(0, 256), title: button.title.slice(0, 20) },
          })),
        },
      },
    };
  }
  if (message.kind === "list") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: message.body },
        action: {
          button: message.button.slice(0, 20),
          sections: [{
            title: "Options",
            rows: message.rows.slice(0, 10).map((row) => ({
              id: row.id.slice(0, 200),
              title: row.title.slice(0, 24),
              description: row.description?.slice(0, 72),
            })),
          }],
        },
      },
    };
  }
  if (message.kind === "carousel") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "carousel",
        body: { text: message.body.slice(0, 1024) },
        action: {
          cards: message.cards.slice(0, 10).map((card, index) => ({
            card_index: index,
            type: "cta_url",
            header: { type: "image", image: { link: card.imageUrl } },
            body: { text: card.body.slice(0, 160) },
            action: {
              name: "cta_url",
              parameters: {
                display_text: card.button.slice(0, 20),
                url: card.url,
              },
            },
          })),
        },
      },
    };
  }
  if (message.kind === "cta") {
    const imageId = message.imageId?.trim() ?? "";
    const imageUrl = message.imageUrl?.trim() ?? "";
    const header = imageId
      ? { type: "image", image: { id: imageId } }
      : imageUrl.startsWith("https://")
        ? { type: "image", image: { link: imageUrl } }
        : null;
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "cta_url",
        ...(header ? { header } : {}),
        body: { text: message.body.slice(0, 1024) },
        action: {
          name: "cta_url",
          parameters: {
            display_text: message.title.slice(0, 20),
            url: message.url,
          },
        },
      },
    };
  }
  if (message.kind === "template") {
    return {
      ...base,
      type: "template",
      template: {
        name: message.name,
        language: { code: message.language },
        components: message.bodyParams?.length
          ? [{
              type: "body",
              parameters: message.bodyParams.map((text) => ({ type: "text", text })),
            }]
          : [],
      },
    };
  }
  return {
    ...base,
    type: "interactive",
    interactive: {
      type: "flow",
      ...(message.media?.startsWith("https://")
        ? { header: { type: "image", image: { link: message.media } } }
        : {}),
      body: { text: message.body },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_id: message.flowId,
          flow_cta: message.cta.slice(0, 30),
          flow_token: message.token,
          flow_action: message.action,
          ...(message.action === "navigate" && message.screen
            ? {
                flow_action_payload: {
                  screen: message.screen,
                  ...(message.data && Object.keys(message.data).length > 0 ? { data: message.data } : {}),
                },
              }
            : {}),
        },
      },
    },
  };
}

export function whatsAppRecipient(e164: string): string {
  return e164.replace(/\D/g, "");
}

export function isWhatsAppDestinationError(error: { code?: number; message?: string; details?: string }): boolean {
  const text = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  if (error.code === 131026 || error.code === 131021) return true;
  return /not a valid whatsapp|not registered on whatsapp|undeliverable|recipient is not/.test(text);
}

export async function sendWhatsAppAuthOtp(
  to: string,
  otp: string,
  config: WhatsAppMessagingConfig = getMessagingConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const missing = missingMessagingSettings(config);
  if (missing.length > 0) {
    throw new Error(`WhatsApp Cloud API is not configured. Missing ${missing.join(", ")}.`);
  }
  const template = process.env.WHATSAPP_AUTH_TEMPLATE_NAME?.trim();
  if (!template) {
    throw new Error("WhatsApp authentication template is not configured. Set WHATSAPP_AUTH_TEMPLATE_NAME.");
  }
  const language = process.env.WHATSAPP_AUTH_TEMPLATE_LANGUAGE?.trim() || "en";
  const includeButton = (process.env.WHATSAPP_AUTH_TEMPLATE_BUTTON ?? "url").trim().toLowerCase() !== "none";
  const recipient = whatsAppRecipient(to);
  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
  const components: Array<Record<string, unknown>> = [
    { type: "body", parameters: [{ type: "text", text: otp }] },
  ];
  if (includeButton) {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: otp }],
    });
  }
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "template",
      template: {
        name: template,
        language: { code: language },
        components,
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const result = await response.json().catch(() => ({})) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string; error_data?: { details?: string }; code?: number };
  };
  if (response.ok) {
    const id = result.messages?.[0]?.id;
    if (!id) throw new Error("WhatsApp provider returned no message ID.");
    return id;
  }
  const providerError = {
    ...(result.error?.code != null ? { code: result.error.code } : {}),
    ...(result.error?.message ? { message: result.error.message } : {}),
    ...(result.error?.error_data?.details ? { details: result.error.error_data.details } : {}),
  };
  if (isWhatsAppDestinationError(providerError)) {
    throw Object.assign(
      new Error("This number is not registered on WhatsApp. Please enter an active WhatsApp number."),
      { status: 400, code: "whatsapp_unavailable" },
    );
  }
  const detail = [result.error?.message, result.error?.error_data?.details]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  throw Object.assign(
    new Error(detail
      ? `WhatsApp could not deliver the verification code (HTTP ${response.status}): ${detail}`
      : `WhatsApp could not deliver the verification code (HTTP ${response.status}).`),
    { status: 502, code: "whatsapp_delivery_failed" },
  );
}

function whatsappImageMime(bytes: Buffer): "image/jpeg" | "image/png" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  return null;
}

/** Download a public product image and upload it to WhatsApp so CTA headers can use a media id. */
export async function uploadWhatsAppImage(
  imageUrl: string,
  config: WhatsAppMessagingConfig = getMessagingConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const source = imageUrl.trim();
  if (!source.startsWith("https://")) {
    throw new Error("WhatsApp notice images must use HTTPS.");
  }
  const missing = missingMessagingSettings(config);
  if (missing.length > 0) {
    throw new Error(`WhatsApp Cloud API is not configured. Missing ${missing.join(", ")}.`);
  }
  const download = await fetchImpl(source, { signal: AbortSignal.timeout(10_000) });
  if (!download.ok) {
    throw new Error(`Could not download the product image (HTTP ${download.status}).`);
  }
  const bytes = Buffer.from(await download.arrayBuffer());
  const mime = whatsappImageMime(bytes);
  if (!mime) throw new Error("WhatsApp notice images must be JPEG or PNG.");
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", mime);
  form.set(
    "file",
    new Blob([bytes], { type: mime }),
    mime === "image/png" ? "product.png" : "product.jpg",
  );
  const upload = await fetchImpl(
    `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/media`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${config.accessToken}` },
      body: form,
      signal: AbortSignal.timeout(15_000),
    },
  );
  const result = await upload.json().catch(() => ({})) as { id?: string; error?: { message?: string } };
  if (!upload.ok || !result.id) {
    throw new Error(result.error?.message || `WhatsApp could not store the product image (HTTP ${upload.status}).`);
  }
  return result.id;
}

export async function sendWhatsAppMessage(
  to: string,
  message: OutboundMessage,
  config: WhatsAppMessagingConfig = getMessagingConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const missing = missingMessagingSettings(config);
  if (missing.length > 0) {
    throw new Error(`WhatsApp Cloud API is not configured. Missing ${missing.join(", ")}.`);
  }
  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
  let lastError = "WhatsApp send failed.";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payloadFor(to, message)),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json().catch(() => ({})) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; error_data?: { details?: string }; code?: number };
    };
    if (message.kind === "flow") {
      console.info(JSON.stringify({
        event: "whatsapp.flow_send_response",
        status: response.status,
        ok: response.ok,
        error: result.error?.message ?? null,
        details: result.error?.error_data?.details ?? null,
        code: result.error?.code ?? null,
        action: message.action,
        flowId: message.flowId,
      }));
    }
    if (response.ok) {
      const id = result.messages?.[0]?.id;
      if (!id) throw new Error("WhatsApp provider returned no message ID.");
      return id;
    }
    const detail = [result.error?.message, result.error?.error_data?.details]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(" ");
    lastError = detail
      ? `WhatsApp provider rejected the message (HTTP ${response.status}): ${detail}`
      : `WhatsApp provider rejected the message (HTTP ${response.status}).`;
    if (!RETRYABLE.has(response.status) || attempt === 1) {
      throw new Error(lastError);
    }
  }
  throw new Error(lastError);
}
