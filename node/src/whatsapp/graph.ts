import { getWhatsAppConfig } from "../services/whatsapp.js";
import { readWhatsAppPublicKey } from "./keys.js";

type GraphErrorBody = {
  error?: { message?: string; code?: number };
};

function graphBase(): { version: string; token: string; phoneNumberId: string } {
  const config = getWhatsAppConfig();
  const token = config.accessToken ?? "";
  const phoneNumberId = config.phoneNumberId ?? "";
  const version = config.apiVersion ?? "v22.0";
  if (!token || !phoneNumberId) {
    throw new Error("WhatsApp Cloud API is not configured.");
  }
  return { version, token, phoneNumberId };
}

async function graphError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as GraphErrorBody;
  return body.error?.message || `HTTP ${response.status}`;
}

/** Upload this server's business public key to the connected phone number. */
export async function setBusinessPublicKey(phoneNumberId?: string): Promise<void> {
  const graph = graphBase();
  const id = phoneNumberId?.trim() || graph.phoneNumberId;
  const response = await fetch(
    `https://graph.facebook.com/${graph.version}/${id}/whatsapp_business_encryption`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${graph.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ business_public_key: readWhatsAppPublicKey().trim() }),
    },
  );
  if (!response.ok) {
    throw new Error(`WhatsApp business public key upload failed: ${await graphError(response)}`);
  }
}

/** Public key currently registered on the phone number, if Meta returns one. */
export async function getBusinessPublicKey(phoneNumberId?: string): Promise<string | null> {
  const graph = graphBase();
  const id = phoneNumberId?.trim() || graph.phoneNumberId;
  const response = await fetch(
    `https://graph.facebook.com/${graph.version}/${id}/whatsapp_business_encryption`,
    { headers: { Authorization: `Bearer ${graph.token}` } },
  );
  if (!response.ok) {
    throw new Error(`WhatsApp business public key lookup failed: ${await graphError(response)}`);
  }
  const body = (await response.json()) as {
    business_public_key?: string;
    data?: Array<{ business_public_key?: string }>;
  };
  return body.business_public_key ?? body.data?.[0]?.business_public_key ?? null;
}
