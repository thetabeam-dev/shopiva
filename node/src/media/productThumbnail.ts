/**
 * Product thumbnail selection.
 * Prefer the first confirmed image. Fall back to the first usable media URL
 * only when the collection has no image.
 */

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif", "heic", "heif"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "m4v", "webm", "avi", "mkv", "3gp", "ogv", "ogg"]);

export type MediaKind = "image" | "video" | "unknown";

export type ProductMediaMetadata = {
  url?: unknown;
  secure_url?: unknown;
  mime?: unknown;
  mimeType?: unknown;
  mimetype?: unknown;
  type?: unknown;
  resource_type?: unknown;
  resourceType?: unknown;
  format?: unknown;
};

export type ProductMediaItem = string | ProductMediaMetadata | null | undefined;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function mediaUrlOf(item: ProductMediaItem): string {
  if (typeof item === "string") return item.trim();
  if (!item || typeof item !== "object") return "";
  return text(item.url) || text(item.secure_url);
}

function kindFromMime(value: string): MediaKind {
  const mime = value.toLowerCase().split(";")[0]?.trim() ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  return "unknown";
}

function kindFromToken(value: string): MediaKind {
  const token = value.toLowerCase();
  if (!token) return "unknown";
  if (token === "image" || token === "photo" || token.startsWith("image/")) return "image";
  if (token === "video" || token.startsWith("video/")) return "video";
  if (IMAGE_EXTENSIONS.has(token)) return "image";
  if (VIDEO_EXTENSIONS.has(token)) return "video";
  return "unknown";
}

function pathnameOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    const withoutQuery = url.split(/[?#]/)[0] ?? url;
    try {
      return decodeURIComponent(withoutQuery);
    } catch {
      return withoutQuery;
    }
  }
}

function extensionOf(pathname: string): string {
  const base = pathname.split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function isUsableMediaUrl(url: string): boolean {
  const value = url.trim();
  if (!value || /\s/.test(value)) return false;
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return Boolean(parsed.hostname);
    } catch {
      return false;
    }
  }
  return /^[\w./%-]+$/.test(value);
}

export function classifyMediaUrl(url: string, metadata: ProductMediaMetadata = {}): MediaKind {
  const mimeKind = kindFromMime(text(metadata.mime) || text(metadata.mimeType) || text(metadata.mimetype) || text(metadata.type));
  if (mimeKind !== "unknown") return mimeKind;

  const resourceKind = kindFromToken(text(metadata.resource_type) || text(metadata.resourceType) || text(metadata.type));
  if (resourceKind !== "unknown") return resourceKind;

  const formatKind = kindFromToken(text(metadata.format));
  if (formatKind !== "unknown") return formatKind;

  const path = pathnameOf(url);
  if (/\/video\/upload\//i.test(path) || /\/video\/upload\//i.test(url)) return "video";
  if (/\/image\/upload\//i.test(path) || /\/image\/upload\//i.test(url)) return "image";

  const extension = extensionOf(path);
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
  return "unknown";
}

export function classifyMediaItem(item: ProductMediaItem): MediaKind {
  const url = mediaUrlOf(item);
  if (!url || !isUsableMediaUrl(url)) return "unknown";
  if (item && typeof item === "object") return classifyMediaUrl(url, item);
  return classifyMediaUrl(url);
}

/**
 * First confirmed image in upload order, otherwise the first usable media URL.
 * Empty or fully invalid collections return null so callers can keep existing validation.
 */
export function selectProductThumbnail(mediaItems: unknown): string | null {
  if (!Array.isArray(mediaItems) || mediaItems.length === 0) return null;
  let fallback: string | null = null;
  for (const item of mediaItems) {
    const url = mediaUrlOf(item as ProductMediaItem);
    if (!url || !isUsableMediaUrl(url)) continue;
    if (!fallback) fallback = url;
    if (classifyMediaItem(item as ProductMediaItem) === "image") return url;
  }
  return fallback;
}
