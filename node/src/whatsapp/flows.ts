import {
  constants,
  createCipheriv,
  createDecipheriv,
  privateDecrypt,
  type KeyObject,
} from "node:crypto";
import { loadWhatsAppPrivateKey } from "./keys.js";

const GCM_TAG_LENGTH = 16;

export type EncryptedFlowRequest = {
  encrypted_aes_key?: string;
  encrypted_flow_data?: string;
  initial_vector?: string;
};

export type DecryptedFlowRequest = {
  decryptedBody: unknown;
  aesKey: Buffer;
  initialVector: Buffer;
};

function requireField(value: string | undefined, name: string): string {
  if (!value) throw new Error(`WhatsApp Flow request is missing ${name}.`);
  return value;
}

/** Decrypt a WhatsApp Flows data-endpoint payload with the business private key. */
export function decryptFlowRequest(
  body: EncryptedFlowRequest,
  privateKey: KeyObject = loadWhatsAppPrivateKey(),
): DecryptedFlowRequest {
  const aesKey = privateDecrypt(
    {
      key: privateKey,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    Buffer.from(requireField(body.encrypted_aes_key, "encrypted_aes_key"), "base64"),
  );
  const flowData = Buffer.from(
    requireField(body.encrypted_flow_data, "encrypted_flow_data"),
    "base64",
  );
  const initialVector = Buffer.from(
    requireField(body.initial_vector, "initial_vector"),
    "base64",
  );
  const decipher = createDecipheriv("aes-128-gcm", aesKey, initialVector);
  decipher.setAuthTag(flowData.subarray(flowData.length - GCM_TAG_LENGTH));
  const plaintext = Buffer.concat([
    decipher.update(flowData.subarray(0, flowData.length - GCM_TAG_LENGTH)),
    decipher.final(),
  ]);
  return {
    decryptedBody: JSON.parse(plaintext.toString("utf8")) as unknown,
    aesKey,
    initialVector,
  };
}

/** Encrypt a Flows endpoint response. Meta expects the request IV with every bit flipped. */
export function encryptFlowResponse(
  response: unknown,
  aesKey: Buffer,
  initialVector: Buffer,
): string {
  const flipped = Buffer.from(initialVector.map((byte) => ~byte));
  const cipher = createCipheriv("aes-128-gcm", aesKey, flipped);
  return Buffer.concat([
    cipher.update(JSON.stringify(response), "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
