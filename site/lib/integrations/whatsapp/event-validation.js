/** Origins Meta uses for Embedded Signup postMessage (v4). */
const META_MESSAGE_ORIGINS = new Set([
  "https://www.facebook.com",
  "https://web.facebook.com",
  "https://facebook.com",
  "https://www.facebook.com:443",
  "https://web.facebook.com:443",
]);

const FINISH_EVENTS = new Set([
  "FINISH",
  "FINISH_ONLY_WABA",
  "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING",
]);

export function isTrustedMetaOrigin(origin) {
  if (!origin) return false;
  if (META_MESSAGE_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    return (
      url.protocol === "https:" &&
      (url.hostname === "facebook.com" || url.hostname.endsWith(".facebook.com"))
    );
  } catch {
    return false;
  }
}

function asRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value;
}

function readOptionalString(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function parseFinishData(raw) {
  const data = asRecord(raw) ?? {};
  return {
    phone_number_id: readOptionalString(data.phone_number_id),
    waba_id: readOptionalString(data.waba_id),
    business_id: readOptionalString(data.business_id),
    ad_account_ids: Array.isArray(data.ad_account_ids)
      ? data.ad_account_ids.filter((v) => typeof v === "string")
      : undefined,
    page_ids: Array.isArray(data.page_ids)
      ? data.page_ids.filter((v) => typeof v === "string")
      : undefined,
    dataset_ids: Array.isArray(data.dataset_ids)
      ? data.dataset_ids.filter((v) => typeof v === "string")
      : undefined,
    catalog_ids: Array.isArray(data.catalog_ids)
      ? data.catalog_ids.filter((v) => typeof v === "string")
      : undefined,
    instagram_account_ids: Array.isArray(data.instagram_account_ids)
      ? data.instagram_account_ids.filter((v) => typeof v === "string")
      : undefined,
    waba_ids: Array.isArray(data.waba_ids)
      ? data.waba_ids.filter((v) => typeof v === "string")
      : undefined,
  };
}

/**
 * Parse a Meta postMessage payload into a normalized Embedded Signup event.
 * @returns {{ kind: 'finish'|'cancel'|'error'|'ignored', [key: string]: unknown }}
 */
export function parseEmbeddedSignupMessage(raw) {
  let payload = raw;
  if (typeof raw === "string") {
    try {
      payload = JSON.parse(raw);
    } catch {
      return { kind: "ignored" };
    }
  }

  const message = asRecord(payload);
  if (!message || message.type !== "WA_EMBEDDED_SIGNUP") {
    return { kind: "ignored" };
  }

  const eventName = String(message.event ?? "").toUpperCase();
  const data = message.data;

  if (FINISH_EVENTS.has(eventName) || eventName.startsWith("FINISH")) {
    return { kind: "finish", event: eventName, data: parseFinishData(data) };
  }

  if (eventName === "CANCEL") {
    const cancelData = asRecord(data) ?? {};
    return {
      kind: "cancel",
      currentStep: readOptionalString(cancelData.current_step),
    };
  }

  if (eventName === "ERROR") {
    const errorData = asRecord(data) ?? {};
    return {
      kind: "error",
      message:
        readOptionalString(errorData.error_message) ||
        "Meta reported an error during WhatsApp signup.",
      code: readOptionalString(errorData.error_code ?? errorData.error_id),
      sessionId: readOptionalString(errorData.session_id),
    };
  }

  return { kind: "ignored" };
}

export function resolveWabaId(data) {
  if (!data) return undefined;
  if (data.waba_id) return data.waba_id;
  if (Array.isArray(data.waba_ids) && data.waba_ids.length) return data.waba_ids[0];
  return undefined;
}
