const OPT_OUT_REPLIES = new Set(["stop", "unsubscribe", "cancel", "end", "quit"]);

export function isWhatsAppOptOutReply(text: unknown): boolean {
  return typeof text === "string" && OPT_OUT_REPLIES.has(text.trim().toLowerCase());
}

export type InboundContent =
  | { kind: "text"; text: string }
  | { kind: "image"; id?: string; caption?: string }
  | { kind: "document"; id?: string; filename?: string; caption?: string }
  | { kind: "audio"; id?: string }
  | { kind: "location"; latitude?: number; longitude?: number; name?: string }
  | { kind: "button"; id: string; title: string }
  | { kind: "list"; id: string; title: string }
  | { kind: "flow"; responseJson: string }
  | { kind: "unsupported"; type: string };

export type InboundMessage = {
  id: string;
  from: string;
  bsuid: string;
  profileName: string;
  timestamp: string;
  type: string;
  content: InboundContent;
};

export type StatusUpdate = {
  id: string;
  status: "sent" | "delivered" | "read" | "failed" | string;
  recipient?: string;
  error?: string;
};

type RawMessage = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { id?: string; caption?: string };
  document?: { id?: string; filename?: string; caption?: string };
  audio?: { id?: string };
  location?: { latitude?: number; longitude?: number; name?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
    nfm_reply?: { response_json?: string };
  };
  button?: { payload?: string; text?: string };
  from_user_id?: string;
  user_id?: string;
};

type RawStatus = {
  id?: string;
  status?: string;
  recipient_id?: string;
  errors?: Array<{ title?: string; message?: string }>;
};

export type WebhookPayload = {
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: {
        messages?: RawMessage[];
        contacts?: Array<{ wa_id?: string; user_id?: string; profile?: { name?: string } }>;
        statuses?: RawStatus[];
      };
    }>;
  }>;
};

function withDefined<T>(value: Record<string, unknown>): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

function contentOf(message: RawMessage): InboundContent {
  const type = message.type ?? "unsupported";
  if (type === "text") return { kind: "text", text: message.text?.body ?? "" };
  if (type === "image") {
    return withDefined<InboundContent>({ kind: "image", id: message.image?.id, caption: message.image?.caption });
  }
  if (type === "document") {
    return withDefined<InboundContent>({
      kind: "document",
      id: message.document?.id,
      filename: message.document?.filename,
      caption: message.document?.caption,
    });
  }
  if (type === "audio") return withDefined<InboundContent>({ kind: "audio", id: message.audio?.id });
  if (type === "location") {
    return withDefined<InboundContent>({
      kind: "location",
      latitude: message.location?.latitude,
      longitude: message.location?.longitude,
      name: message.location?.name,
    });
  }
  if (type === "interactive" && message.interactive?.type === "button_reply") {
    return {
      kind: "button",
      id: message.interactive.button_reply?.id ?? "",
      title: message.interactive.button_reply?.title ?? "",
    };
  }
  if (type === "interactive" && message.interactive?.type === "list_reply") {
    return {
      kind: "list",
      id: message.interactive.list_reply?.id ?? "",
      title: message.interactive.list_reply?.title ?? "",
    };
  }
  if (type === "interactive" && message.interactive?.type === "nfm_reply") {
    return { kind: "flow", responseJson: message.interactive.nfm_reply?.response_json ?? "{}" };
  }
  if (type === "button") {
    return {
      kind: "button",
      id: message.button?.payload ?? "",
      title: message.button?.text ?? "",
    };
  }
  return { kind: "unsupported", type };
}

export function parseWebhook(payload: WebhookPayload): {
  messages: InboundMessage[];
  statuses: StatusUpdate[];
} {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field && change.field !== "messages") continue;
      const contacts = change.value?.contacts ?? [];
      for (const message of change.value?.messages ?? []) {
        const contact = contacts.find((item) => item.wa_id === message.from) ?? contacts[0];
        const bsuid = (message.from_user_id || message.user_id || contact?.user_id || "").trim();
        const profileName = String(contact?.profile?.name ?? "").trim();
        if (!message.id || (!message.from && !bsuid)) continue;
        console.info(JSON.stringify({
          event: "whatsapp.inbound_identity",
          messageId: message.id,
          type: message.type ?? "unsupported",
          hasFrom: Boolean(message.from),
          hasWaId: contacts.some((contact) => Boolean(contact.wa_id)),
          hasBsuid: Boolean(bsuid),
        }));
        messages.push({
          id: message.id,
          from: (contact?.wa_id || message.from || "").trim(),
          bsuid,
          profileName,
          timestamp: message.timestamp ?? "",
          type: message.type ?? "unsupported",
          content: contentOf(message),
        });
      }
      for (const status of change.value?.statuses ?? []) {
        if (!status.id || !status.status) continue;
        const failure = status.errors?.[0];
        statuses.push(withDefined<StatusUpdate>({
          id: status.id,
          status: status.status,
          recipient: status.recipient_id,
          error: failure?.message || failure?.title,
        }));
      }
    }
  }
  return { messages, statuses };
}

export type FlowSubmission = {
  flowToken: string | null;
  values: Record<string, unknown>;
};

/** Parse an nfm_reply response_json. This is not an encrypted data-exchange body. */
export function parseFlowSubmission(responseJson: string): FlowSubmission {
  let parsed: unknown;
  try {
    parsed = JSON.parse(responseJson);
  } catch {
    return { flowToken: null, values: {} };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { flowToken: null, values: {} };
  }
  const values = parsed as Record<string, unknown>;
  const token = values.flow_token;
  return {
    flowToken: typeof token === "string" ? token : null,
    values,
  };
}
