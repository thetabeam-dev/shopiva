const CLOUDINARY_HOST = "res.cloudinary.com";

export type ParsedCloudinaryUrl = {
  cloudName: string;
  resourceType: "image" | "video" | "raw";
  deliveryType: string;
  transformations: string | null;
  version: string | null;
  publicId: string;
  format: string | null;
  originalUrl: string;
};

/** Strip Cloudinary delivery transforms so we match the stored original. */
export function canonicalCloudinaryUrl(url: string): string {
  const parsed = parseCloudinaryUrl(url);
  if (!parsed) return String(url ?? "").trim();
  const ext = parsed.format ? `.${parsed.format}` : "";
  const version = parsed.version ? `${parsed.version}/` : "";
  return `https://${CLOUDINARY_HOST}/${parsed.cloudName}/${parsed.resourceType}/${parsed.deliveryType}/${version}${parsed.publicId}${ext}`;
}

export function parseCloudinaryUrl(raw: unknown): ParsedCloudinaryUrl | null {
  const url = String(raw ?? "").trim();
  if (!url.includes(CLOUDINARY_HOST)) return null;
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith(CLOUDINARY_HOST)) return null;
    const parts = parsed.pathname.split("/").filter(Boolean);
    // /<cloud>/<resource>/<type>/[transforms/]/[v123/]<public_id>[.ext]
    if (parts.length < 4) return null;
    const cloudName = parts[0] ?? "";
    const resourceType = parts[1] === "video" || parts[1] === "raw" ? parts[1] : "image";
    const deliveryType = parts[2] ?? "upload";
    let i = 3;
    let transformations: string | null = null;
    if (parts[i] && !parts[i]!.startsWith("v") && parts[i]!.includes(",")) {
      transformations = parts[i] ?? null;
      i += 1;
    }
    let version: string | null = null;
    if (parts[i] && /^v\d+$/.test(parts[i]!)) {
      version = parts[i] ?? null;
      i += 1;
    }
    const rest = parts.slice(i);
    if (!rest.length) return null;
    const last = rest[rest.length - 1] ?? "";
    const dot = last.lastIndexOf(".");
    let format: string | null = null;
    if (dot > 0) {
      format = last.slice(dot + 1);
      rest[rest.length - 1] = last.slice(0, dot);
    }
    const publicId = rest.join("/");
    return {
      cloudName,
      resourceType,
      deliveryType,
      transformations,
      version,
      publicId,
      format,
      originalUrl: url,
    };
  } catch {
    return null;
  }
}

export function originalDownloadUrl(resource: {
  secure_url?: string;
  url?: string;
  resource_type?: string;
  public_id?: string;
  format?: string;
  version?: number | string;
}): string {
  const fallback = String(resource.secure_url ?? resource.url ?? "").trim();
  if (fallback) return fallback;
  const publicId = String(resource.public_id ?? "").trim();
  const format = String(resource.format ?? "").trim();
  const type = String(resource.resource_type ?? "image").trim() || "image";
  const cloud = process.env.CLOUDINARY_CLOUD_NAME?.trim() ?? "";
  const versionRaw = resource.version;
  const version =
    versionRaw == null || versionRaw === ""
      ? ""
      : String(versionRaw).startsWith("v")
        ? `${versionRaw}/`
        : `v${versionRaw}/`;
  if (publicId && cloud) {
    return `https://${CLOUDINARY_HOST}/${cloud}/${type}/upload/${version}${publicId}${format ? `.${format}` : ""}`;
  }
  return fallback;
}

export function r2ObjectKeyFromCloudinary(resource: {
  public_id?: string;
  asset_folder?: string;
  filename?: string;
  format?: string;
  resource_type?: string;
  secure_url?: string;
}): string {
  const publicId = String(resource.public_id ?? "").trim();
  const format = String(resource.format ?? "").trim();
  const parsed = parseCloudinaryUrl(resource.secure_url);
  const id = publicId || parsed?.publicId || "";
  const ext = format || parsed?.format || "";
  if (!id) throw new Error("Cloudinary resource is missing public_id.");
  if (ext && !id.toLowerCase().endsWith(`.${ext.toLowerCase()}`)) return `${id}.${ext}`;
  return id;
}
