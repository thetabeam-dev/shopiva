import { createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const keysDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "keys");

function pemFromEnv(name: string): string | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  return raw.replace(/\\n/g, "\n");
}

function readPemFile(filename: string): string {
  return fs.readFileSync(path.join(keysDir, filename), "utf8");
}

/** Business public key uploaded to Meta for WhatsApp Flows encryption. */
export function readWhatsAppPublicKey(): string {
  return (pemFromEnv("WHATSAPP_PUBLIC_KEY") ?? readPemFile("public.pem")).trim() + "\n";
}

/** Encrypted PKCS#8 private key. Unlock with WHATSAPP_PRIVATE_KEY_PASSPHRASE. */
export function readWhatsAppPrivateKeyPem(): string {
  return (pemFromEnv("WHATSAPP_PRIVATE_KEY") ?? readPemFile("private.pem")).trim() + "\n";
}

export function loadWhatsAppPublicKey(): KeyObject {
  return createPublicKey(readWhatsAppPublicKey());
}

export function loadWhatsAppPrivateKey(): KeyObject {
  const passphrase =
    process.env.WHATSAPP_FLOW_PASSPHRASE?.trim() ||
    process.env.WHATSAPP_PRIVATE_KEY_PASSPHRASE?.trim();
  if (!passphrase) {
    throw new Error(
      "Set WHATSAPP_FLOW_PASSPHRASE to unlock the WhatsApp private key.",
    );
  }
  return createPrivateKey({
    key: pemFromEnv("WHATSAPP_FLOW_PRIVATE_KEY") ?? readWhatsAppPrivateKeyPem(),
    format: "pem",
    passphrase,
  });
}
