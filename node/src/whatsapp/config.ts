export type WhatsAppMessagingConfig = {
  accessToken: string;
  phoneNumberId: string;
  wabaId: string;
  appSecret: string;
  verifyToken: string;
  apiVersion: string;
  siteOrigin: string;
};

function pick(env: NodeJS.ProcessEnv, ...names: string[]): string {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return "";
}

export function getMessagingConfig(env: NodeJS.ProcessEnv = process.env): WhatsAppMessagingConfig {
  const apiVersion = pick(env, "META_GRAPH_API_VERSION", "WHATSAPP_API_VERSION") || "v23.0";
  return {
    accessToken: pick(env, "META_ACCESS_TOKEN", "WHATSAPP_ACCESS_TOKEN", "META_APP_TOKEN"),
    phoneNumberId: pick(env, "META_PHONE_NUMBER_ID", "WHATSAPP_PHONE_NUMBER_ID"),
    wabaId: pick(env, "META_WABA_ID"),
    appSecret: pick(env, "META_APP_SECRET", "WHATSAPP_APP_SECRET"),
    verifyToken: pick(env, "META_WEBHOOK_VERIFY_TOKEN", "WHATSAPP_WEBHOOK_VERIFY_TOKEN"),
    apiVersion: /^v\d+\.\d+$/.test(apiVersion) ? apiVersion : "v23.0",
    siteOrigin: (
      pick(env, "WHATSAPP_CONNECT_SITE_ORIGIN", "SITE_ORIGIN") || "https://www.deedyte.com"
    ).replace(/\/+$/, ""),
  };
}

export function missingMessagingSettings(config = getMessagingConfig()): string[] {
  const missing: string[] = [];
  if (!config.accessToken) missing.push("META_ACCESS_TOKEN or META_APP_TOKEN");
  if (!config.phoneNumberId) missing.push("META_PHONE_NUMBER_ID");
  if (!config.apiVersion) missing.push("META_GRAPH_API_VERSION");
  return missing;
}

export function isMessagingConfigured(config = getMessagingConfig()): boolean {
  return missingMessagingSettings(config).length === 0;
}
