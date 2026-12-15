import { v2 as cloudinary } from "cloudinary";
import {
  buildObjectKey,
  deleteR2Object,
  getR2Config,
  isR2Configured,
  objectKeyFromPublicUrl,
  putR2Object,
} from "./r2.js";
import { parseCloudinaryUrl } from "./cloudinaryUrl.js";

export type UploadedMedia = {
  url: string;
  public_id: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
};

function ensureCloudinaryConfig(): void {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("CLOUDINARY_* credentials are required to delete legacy Cloudinary URLs.");
  }
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
  });
}

export function mediaProvider(): "r2" | "cloudinary" {
  return isR2Configured() ? "r2" : "cloudinary";
}

/**
 * Upload a buffer to Cloudflare R2.
 * `folder` is the logical path (same folders used historically on Cloudinary).
 * New uploads require R2_* env vars — Cloudinary is no longer used for writes.
 */
export async function uploadMediaFile(params: {
  buffer: Buffer;
  mime: string;
  folder: string;
  originalName?: string;
}): Promise<UploadedMedia> {
  if (!isR2Configured()) {
    throw new Error(
      "Cloudflare R2 is required for uploads. Set R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_PUBLIC_URL.",
    );
  }
  const mime = params.mime || "application/octet-stream";
  const folder = String(params.folder ?? "").trim();
  const objectKey = buildObjectKey(folder, mime, params.originalName);
  const stored = await putR2Object({
    objectKey,
    body: params.buffer,
    contentType: mime,
  });
  const format = objectKey.split(".").pop() ?? "";
  return {
    url: stored.url,
    public_id: objectKey.replace(/\.[^.]+$/, ""),
    width: 0,
    height: 0,
    format,
    bytes: stored.bytes,
  };
}

/**
 * Delete a managed media URL. R2 objects are deleted by public URL key;
 * legacy Cloudinary URLs still call Cloudinary destroy when credentials exist.
 */
export async function deleteMediaUrl(url: string, type: "image" | "video" | "raw" = "image"): Promise<void> {
  const trimmed = String(url ?? "").trim();
  if (!trimmed) return;
  const r2Key = objectKeyFromPublicUrl(trimmed);
  if (r2Key && getR2Config()) {
    await deleteR2Object({ objectKey: r2Key });
    return;
  }
  const parsed = parseCloudinaryUrl(trimmed);
  if (!parsed) return;
  ensureCloudinaryConfig();
  const result = await cloudinary.uploader.destroy(parsed.publicId, {
    invalidate: true,
    resource_type: type === "video" ? "video" : parsed.resourceType === "raw" ? "raw" : "image",
  });
  if (result.result === "not found") return;
  if (result.result !== "ok") {
    throw new Error(`Failed to delete Cloudinary asset (${String(result.result)}).`);
  }
}

export function isManagedMediaUrl(url: string): boolean {
  const trimmed = String(url ?? "").trim();
  return Boolean(objectKeyFromPublicUrl(trimmed) || parseCloudinaryUrl(trimmed));
}

export function isVideoMediaUrl(url: string): boolean {
  const value = String(url ?? "").trim();
  if (!value) return false;
  if (/\.(mp4|webm|mov|m4v|ogv|ogg|avi|mkv)(\?|#|$)/i.test(value)) return true;
  return /\/video\/upload\//i.test(value);
}
