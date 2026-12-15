import { randomUUID } from "crypto";
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export type R2Config = {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string;
  jurisdiction: string | null;
  /** Override S3 API endpoint (defaults to account/jurisdiction Cloudflare URL). */
  endpoint: string | null;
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

export function isR2Configured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getR2Config(env) != null;
}

export function r2S3Endpoint(config: R2Config): string {
  if (config.endpoint) return config.endpoint;
  const host = config.jurisdiction
    ? `${config.accountId}.${config.jurisdiction}.r2.cloudflarestorage.com`
    : `${config.accountId}.r2.cloudflarestorage.com`;
  return `https://${host}`;
}

export function createR2Client(config = getR2Config()): S3Client {
  if (!config) throw new Error("Cloudflare R2 is not configured.");
  return new S3Client({
    region: "auto",
    endpoint: r2S3Endpoint(config),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    // AWS SDK v3.729+ default checksums are rejected by R2.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

export function publicObjectUrl(objectKey: string, config = getR2Config()): string {
  if (!config) throw new Error("Cloudflare R2 is not configured.");
  return `${config.publicUrl}/${objectKey.replace(/^\/+/, "")}`;
}

export function objectKeyFromPublicUrl(url: string, config = getR2Config()): string | null {
  if (!config) return null;
  const trimmed = String(url ?? "").trim();
  const prefix = `${config.publicUrl}/`;
  if (!trimmed.startsWith(prefix)) return null;
  return decodeURIComponent(trimmed.slice(prefix.length).replace(/^\/+/, ""));
}

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/x-matroska": "mkv",
  "video/x-msvideo": "avi",
  "application/pdf": "pdf",
};

export function extensionForMime(mime: string, originalName = ""): string {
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

function sendOptions(timeoutMs?: number): { abortSignal?: AbortSignal } {
  if (timeoutMs == null || timeoutMs <= 0) return {};
  return { abortSignal: AbortSignal.timeout(timeoutMs) };
}

function s3HttpStatus(error: unknown): number {
  if (!error || typeof error !== "object" || !("$metadata" in error)) return 0;
  const meta = error.$metadata;
  if (!meta || typeof meta !== "object" || !("httpStatusCode" in meta)) return 0;
  return Number(meta.httpStatusCode) || 0;
}

function s3ErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  if ("name" in error && error.name) return String(error.name);
  if ("Code" in error && error.Code) return String(error.Code);
  return "";
}

function isNotFoundError(error: unknown): boolean {
  const name = s3ErrorCode(error);
  const httpStatus = s3HttpStatus(error);
  return (
    httpStatus === 404 ||
    name === "NotFound" ||
    name === "404" ||
    name === "NoSuchKey"
  );
}

export function isR2AccessDenied(error: unknown): boolean {
  const name = s3ErrorCode(error);
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    s3HttpStatus(error) === 403 ||
    name === "AccessDenied" ||
    name === "AccessDeniedException" ||
    /access denied/i.test(message)
  );
}

export function formatR2Error(operation: string, error: unknown): Error {
  const code = s3ErrorCode(error) || "Error";
  const status = s3HttpStatus(error);
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`${operation} ${code}${status ? ` HTTP ${status}` : ""}: ${message}`);
}

export async function putR2Object(params: {
  client?: S3Client;
  config?: R2Config | null;
  objectKey: string;
  body: Buffer | Uint8Array;
  contentType: string;
  timeoutMs?: number;
}): Promise<{ objectKey: string; url: string; bytes: number }> {
  const config = params.config ?? getR2Config();
  if (!config) throw new Error("Cloudflare R2 is not configured.");
  const client = params.client ?? createR2Client(config);
  const body = params.body instanceof Buffer ? params.body : Buffer.from(params.body);
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: params.objectKey,
        Body: body,
        ContentType: params.contentType || "application/octet-stream",
      }),
      sendOptions(params.timeoutMs),
    );
  } catch (error) {
    throw formatR2Error("PutObject", error);
  }
  return {
    objectKey: params.objectKey,
    url: publicObjectUrl(params.objectKey, config),
    bytes: body.length,
  };
}

export async function headR2Object(params: {
  client?: S3Client;
  config?: R2Config | null;
  objectKey: string;
  timeoutMs?: number;
}): Promise<{ exists: boolean; contentLength?: number; contentType?: string }> {
  const config = params.config ?? getR2Config();
  if (!config) throw new Error("Cloudflare R2 is not configured.");
  const client = params.client ?? createR2Client(config);
  try {
    const res = await client.send(
      new HeadObjectCommand({ Bucket: config.bucket, Key: params.objectKey }),
      sendOptions(params.timeoutMs),
    );
    return {
      exists: true,
      ...(res.ContentLength != null ? { contentLength: res.ContentLength } : {}),
      ...(res.ContentType ? { contentType: res.ContentType } : {}),
    };
  } catch (error) {
    if (isNotFoundError(error)) return { exists: false };
    throw formatR2Error("HeadObject", error);
  }
}

export async function deleteR2Object(params: {
  client?: S3Client;
  config?: R2Config | null;
  objectKey: string;
}): Promise<void> {
  const config = params.config ?? getR2Config();
  if (!config) throw new Error("Cloudflare R2 is not configured.");
  const client = params.client ?? createR2Client(config);
  await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: params.objectKey }));
}
