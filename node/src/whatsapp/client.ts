import { getMessagingConfig, missingMessagingSettings, type WhatsAppMessagingConfig } from "./config.js";

export type OutboundButton = { id: string; title: string };
export type OutboundRow = { id: string; title: string; description?: string };

export type OutboundMessage =
  | { kind: "text"; body: string }
  | { kind: "buttons"; body: string; buttons: OutboundButton[]; image?: string }
  | { kind: "list"; body: string; button: string; rows: OutboundRow[] }
  | { kind: "image"; link: string; caption?: string }
  | { kind: "cta"; body: string; url: string; title: string }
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
const INTERACTIVE_BODY_MAX = 1024;
const SHOP_BUTTON: OutboundButton = { id: "cmd:shop", title: "Start Shopping" };

function shopFollowUp(): OutboundMessage {
  return {
    kind: "buttons",
    body: "Tap Start Shopping to open the shop again.",
    buttons: [SHOP_BUTTON],
  };
}

function buttonsWithShopLast(buttons: OutboundButton[]): OutboundButton[] {
  const others = buttons.filter((button) => button.id !== SHOP_BUTTON.id);
  return [...others.slice(0, 2), SHOP_BUTTON];
}

/** Adds the /shop return button. Message types that cannot carry reply buttons get a follow-up. */
export function withShopReturn(message: OutboundMessage): { primary: OutboundMessage; followUp: OutboundMessage | null } {
  if (message.kind === "text") {
    if (message.body.length <= INTERACTIVE_BODY_MAX) {
      return {
        primary: { kind: "buttons", body: message.body, buttons: [SHOP_BUTTON] },
        followUp: null,
      };
    }
    return { primary: message, followUp: shopFollowUp() };
  }
  if (message.kind === "buttons") {
    return {
      primary: { ...message, buttons: buttonsWithShopLast(message.buttons) },
      followUp: null,
    };
  }
  if (message.kind === "image") {
    const body = (message.caption || "DeeDyte").slice(0, INTERACTIVE_BODY_MAX);
    return {
      primary: {
        kind: "buttons",
        body,
        buttons: [SHOP_BUTTON],
        ...(message.link.startsWith("https://") ? { image: message.link } : {}),
      },
      followUp: null,
    };
  }
  return { primary: message, followUp: shopFollowUp() };
}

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
        ...(message.image?.startsWith("https://")
          ? { header: { type: "image", image: { link: message.image } } }
          : {}),
        body: { text: message.body.slice(0, INTERACTIVE_BODY_MAX) },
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
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "cta_url",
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

async function sendOnce(
  to: string,
  message: OutboundMessage,
  config: WhatsAppMessagingConfig,
  fetchImpl: typeof fetch,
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

export async function sendWhatsAppMessage(
  to: string,
  message: OutboundMessage,
  config: WhatsAppMessagingConfig = getMessagingConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const { primary, followUp } = withShopReturn(message);
  const id = await sendOnce(to, primary, config, fetchImpl);
  if (followUp) {
    try {
      await sendOnce(to, followUp, config, fetchImpl);
    } catch (error) {
      console.error(JSON.stringify({
        event: "whatsapp.shop_button_failed",
        error: error instanceof Error ? error.message : "send failed",
      }));
    }
  }
  return id;
}
