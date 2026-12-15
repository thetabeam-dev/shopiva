import { randomUUID } from "crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export type R2Config = {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string;
  jurisdiction: string | null;
  endpoint: string | null;
};

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

export function getR2Config(env: NodeJS.ProcessEnv = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const bucket = env.R2_BUCKET_NAME?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const publicUrl = (env.R2_PUBLIC_URL ?? "").trim().replace(/\/$/, "");
  const jurisdiction = env.R2_JURISDICTION?.trim() || null;
  const endpoint = (env.R2_ENDPOINT ?? "").trim().replace(/\/$/, "") || null;
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey || !publicUrl) return null;
  return { accountId, bucket, accessKeyId, secretAccessKey, publicUrl, jurisdiction, endpoint };
}

function r2S3Endpoint(config: R2Config): string {
  if (config.endpoint) return config.endpoint;
  const host = config.jurisdiction
    ? `${config.accountId}.${config.jurisdiction}.r2.cloudflarestorage.com`
    : `${config.accountId}.r2.cloudflarestorage.com`;
  return `https://${host}`;
}

function createR2Client(config: R2Config): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: r2S3Endpoint(config),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

function extensionForMime(mime: string, originalName = ""): string {
  const fromMime = EXT_BY_MIME[mime.toLowerCase()];
  if (fromMime) return fromMime;
  const fromName = originalName.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  return "bin";
}

export function buildObjectKey(folder: string, mime: string, originalName = ""): string {
  const cleanFolder = String(folder ?? "")
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\s+/g, "-");
  const ext = extensionForMime(mime, originalName);
  const name = `${randomUUID()}.${ext}`;
  return cleanFolder ? `${cleanFolder}/${name}` : name;
}

export async function uploadToR2(params: {
  buffer: Buffer;
  mime: string;
  folder: string;
  originalName?: string;
}): Promise<{ url: string; publicId: string; bytes: number }> {
  const config = getR2Config();
  if (!config) {
    throw new Error(
      "Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_PUBLIC_URL.",
    );
  }
  const mime = params.mime || "application/octet-stream";
  const objectKey = buildObjectKey(params.folder, mime, params.originalName);
  const client = createR2Client(config);
  await client.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
      Body: params.buffer,
      ContentType: mime,
    }),
  );
  return {
    url: `${config.publicUrl}/${objectKey}`,
    publicId: objectKey.replace(/\.[^.]+$/, ""),
    bytes: params.buffer.length,
  };
}

/** Public base URL for marketing assets already migrated to R2. */
export function r2PublicBase(): string {
  return (process.env.R2_PUBLIC_URL ?? process.env.NEXT_PUBLIC_R2_PUBLIC_URL ?? "")
    .trim()
    .replace(/\/$/, "");
}
