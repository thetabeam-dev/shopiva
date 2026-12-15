/**
 * Cloudinary → Cloudflare R2 media migration.
 *
 * Usage:
 *   npx dotenv-cli -e ./.env -- npx tsx src/scripts/migrate-cloudinary-to-r2.ts --dry-run
 *   npx dotenv-cli -e ./.env -- npx tsx src/scripts/migrate-cloudinary-to-r2.ts --review-mapping
 *   npx dotenv-cli -e ./.env -- npx tsx src/scripts/migrate-cloudinary-to-r2.ts --migrate
 *   npx dotenv-cli -e ./.env -- npx tsx src/scripts/migrate-cloudinary-to-r2.ts --verify
 *   npx dotenv-cli -e ./.env -- npx tsx src/scripts/migrate-cloudinary-to-r2.ts --update-database --mapping-approved --manifest=...
 *
 * Database updates require --mapping-approved and a reviewed manifest file.
 */
import { createHash } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";
import pg from "pg";
import {
  parseCloudinaryUrl,
  r2ObjectKeyFromCloudinary,
} from "../media/cloudinaryUrl.js";
import {
  createR2Client,
  getR2Config,
  headR2Object,
  isR2AccessDenied,
  putR2Object,
  r2S3Endpoint,
} from "../media/r2.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

type Confidence = "confirmed" | "uncertain" | "unresolved";

type DbReference = {
  entityType: string;
  entityId: string;
  purpose: string;
  databaseModel: string;
  databaseField: string;
  databasePath: string | null;
  originalValue: string;
  evidence: string;
  confidence: Confidence;
};

type ManifestEntry = {
  source: {
    provider: "cloudinary";
    publicId: string;
    originalUrl: string;
    assetFolder: string;
    filename: string;
    resourceType: string;
    format: string;
    bytes: number;
    version: string | number | null;
  };
  identity: DbReference | null;
  references: DbReference[];
  destination: {
    provider: "cloudflare-r2";
    bucket: string;
    objectKey: string;
    url: string;
  };
  migration: {
    uploadStatus: "pending" | "uploaded" | "skipped" | "failed";
    verificationStatus: "pending" | "verified" | "failed";
    databaseUpdateStatus: "pending" | "updated" | "skipped" | "failed";
    sha256?: string;
    error?: string;
  };
};

type Report = {
  generatedAt: string;
  cloudName: string;
  bucket: string;
  publicUrl: string;
  totals: Record<string, number>;
  entries: ManifestEntry[];
};

const WORK_DIR = path.resolve(__dirname, "../../.migration/cloudinary-r2");

function argFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function argValue(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

function configureCloudinary(): void {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required.");
  }
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
}

async function listCloudinaryResources(): Promise<Record<string, unknown>[]> {
  const types = ["image", "video", "raw"] as const;
  const out: Record<string, unknown>[] = [];
  for (const resourceType of types) {
    let nextCursor: string | undefined;
    do {
      const page = (await cloudinary.api.resources({
        type: "upload",
        resource_type: resourceType,
        max_results: 500,
        next_cursor: nextCursor,
      })) as { resources?: Record<string, unknown>[]; next_cursor?: string };
      out.push(...(page.resources ?? []));
      nextCursor = page.next_cursor;
    } while (nextCursor);
  }
  return out;
}

function collectStrings(value: unknown, pathParts: string[] = []): { value: string; path: string }[] {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? [{ value: trimmed, path: pathParts.join(".") }] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectStrings(item, [...pathParts, String(index)]));
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      collectStrings(child, [...pathParts, key]),
    );
  }
  return [];
}

function urlMatchesPublicId(url: string, publicId: string): boolean {
  const parsed = parseCloudinaryUrl(url);
  if (parsed?.publicId === publicId) return true;
  const needle = `/${publicId}`;
  return url.includes(needle) || url.includes(`${publicId}.`);
}

async function loadDatabaseReferences(pool: pg.Pool): Promise<DbReference[]> {
  const refs: DbReference[] = [];
  const push = (
    row: Record<string, unknown>,
    opts: Omit<DbReference, "originalValue" | "evidence" | "confidence"> & { value: unknown },
  ) => {
    for (const found of collectStrings(opts.value)) {
      if (!found.value.includes("res.cloudinary.com") && !found.value.includes("cloudinary")) continue;
      refs.push({
        entityType: opts.entityType,
        entityId: opts.entityId,
        purpose: opts.purpose,
        databaseModel: opts.databaseModel,
        databaseField: opts.databaseField,
        databasePath: found.path || opts.databasePath,
        originalValue: found.value,
        evidence: `Exact value in ${opts.databaseModel}.${opts.databaseField}${found.path ? ` @ ${found.path}` : ""}`,
        confidence: "confirmed",
      });
    }
  };

  const tables = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  const names = new Set(tables.rows.map((r) => r.table_name));

  if (names.has("users")) {
    const { rows } = await pool.query(`SELECT id, photo FROM users WHERE photo IS NOT NULL AND photo <> ''`);
    for (const row of rows) {
      push(row, {
        entityType: "User",
        entityId: String(row.id),
        purpose: "USER_PROFILE_IMAGE",
        databaseModel: "users",
        databaseField: "photo",
        databasePath: null,
        value: row.photo,
      });
    }
  }

  if (names.has("shops")) {
    const { rows } = await pool.query(
      `SELECT id, logo, banner, verificationdocuments FROM shops`,
    );
    for (const row of rows) {
      push(row, {
        entityType: "VendorShop",
        entityId: String(row.id),
        purpose: "SHOP_LOGO",
        databaseModel: "shops",
        databaseField: "logo",
        databasePath: null,
        value: row.logo,
      });
      push(row, {
        entityType: "VendorShop",
        entityId: String(row.id),
        purpose: "SHOP_BANNER",
        databaseModel: "shops",
        databaseField: "banner",
        databasePath: null,
        value: row.banner,
      });
      push(row, {
        entityType: "VendorShop",
        entityId: String(row.id),
        purpose: "SHOP_VERIFICATION_DOCUMENT",
        databaseModel: "shops",
        databaseField: "verificationdocuments",
        databasePath: null,
        value: row.verificationdocuments,
      });
    }
  }

  if (names.has("products")) {
    const cols = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'products'`,
    );
    const colset = new Set(cols.rows.map((c) => c.column_name));
    const select = ["id", "images", "thumbnail_url"]
      .concat(colset.has("videos") ? ["videos"] : [])
      .join(", ");
    const { rows } = await pool.query(`SELECT ${select} FROM products`);
    for (const row of rows) {
      push(row, {
        entityType: "Product",
        entityId: String(row.id),
        purpose: "PRODUCT_IMAGE",
        databaseModel: "products",
        databaseField: "images",
        databasePath: null,
        value: row.images,
      });
      push(row, {
        entityType: "Product",
        entityId: String(row.id),
        purpose: "PRODUCT_THUMBNAIL",
        databaseModel: "products",
        databaseField: "thumbnail_url",
        databasePath: null,
        value: row.thumbnail_url,
      });
      if (colset.has("videos")) {
        push(row, {
          entityType: "Product",
          entityId: String(row.id),
          purpose: "PRODUCT_VIDEO",
          databaseModel: "products",
          databaseField: "videos",
          databasePath: null,
          value: row.videos,
        });
      }
    }
  }

  if (names.has("product_reviews")) {
    const { rows } = await pool.query(`SELECT id, product_id, image_urls FROM product_reviews`);
    for (const row of rows) {
      push(row, {
        entityType: "ProductReview",
        entityId: String(row.id),
        purpose: "PRODUCT_REVIEW_IMAGE",
        databaseModel: "product_reviews",
        databaseField: "image_urls",
        databasePath: null,
        value: row.image_urls,
      });
    }
  }

  if (names.has("reviews")) {
    const { rows } = await pool.query(`SELECT id, shop_id, image_urls FROM reviews`);
    for (const row of rows) {
      push(row, {
        entityType: "ShopReview",
        entityId: String(row.id),
        purpose: "SHOP_REVIEW_IMAGE",
        databaseModel: "reviews",
        databaseField: "image_urls",
        databasePath: null,
        value: row.image_urls,
      });
    }
  }

  if (names.has("chat_message_attachments")) {
    const { rows } = await pool.query(`SELECT id, message_id, url FROM chat_message_attachments`);
    for (const row of rows) {
      push(row, {
        entityType: "ChatMessageAttachment",
        entityId: String(row.id),
        purpose: "CHAT_ATTACHMENT",
        databaseModel: "chat_message_attachments",
        databaseField: "url",
        databasePath: null,
        value: row.url,
      });
    }
  }

  if (names.has("disputes")) {
    const { rows } = await pool.query(`SELECT id, metadata, response FROM disputes`);
    for (const row of rows) {
      push(row, {
        entityType: "Dispute",
        entityId: String(row.id),
        purpose: "DISPUTE_EVIDENCE",
        databaseModel: "disputes",
        databaseField: "metadata",
        databasePath: null,
        value: row.metadata,
      });
      push(row, {
        entityType: "Dispute",
        entityId: String(row.id),
        purpose: "DISPUTE_RESPONSE_MEDIA",
        databaseModel: "disputes",
        databaseField: "response",
        databasePath: null,
        value: row.response,
      });
    }
  }

  if (names.has("order_events")) {
    const { rows } = await pool.query(`SELECT id, order_id, meta FROM order_events WHERE meta IS NOT NULL`);
    for (const row of rows) {
      push(row, {
        entityType: "OrderEvent",
        entityId: String(row.id),
        purpose: "ORDER_EVENT_MEDIA",
        databaseModel: "order_events",
        databaseField: "meta",
        databasePath: null,
        value: row.meta,
      });
    }
  }

  if (names.has("logistics_providers")) {
    const { rows } = await pool.query(`SELECT id, logo_url FROM logistics_providers`);
    for (const row of rows) {
      push(row, {
        entityType: "LogisticsProvider",
        entityId: String(row.id),
        purpose: "LOGISTICS_LOGO",
        databaseModel: "logistics_providers",
        databaseField: "logo_url",
        databasePath: null,
        value: row.logo_url,
      });
    }
  }

  return refs;
}

function buildManifest(
  resources: Record<string, unknown>[],
  refs: DbReference[],
  bucket: string,
  publicUrl: string,
): ManifestEntry[] {
  const usedKeys = new Map<string, string>();
  return resources.map((resource) => {
    const publicId = String(resource.public_id ?? "");
    const originalUrl = String(resource.secure_url ?? resource.url ?? "");
    const matches = refs.filter(
      (ref) =>
        parseCloudinaryUrl(ref.originalValue)?.publicId === publicId ||
        urlMatchesPublicId(ref.originalValue, publicId),
    );
    const uniqueEntities = new Set(matches.map((m) => `${m.databaseModel}:${m.entityId}`));
    let confidence: Confidence = matches.length ? "confirmed" : "unresolved";
    if (uniqueEntities.size > 1) confidence = "uncertain";
    const identity = matches[0]
      ? { ...matches[0], confidence: matches.length === 1 ? "confirmed" : confidence }
      : null;
    const objectKey = r2ObjectKeyFromCloudinary({
      public_id: publicId,
      asset_folder: String(resource.asset_folder ?? ""),
      format: String(resource.format ?? ""),
      secure_url: originalUrl,
    });
    const existing = usedKeys.get(objectKey);
    if (existing && existing !== publicId) {
      throw new Error(`Object key collision: ${objectKey} for ${publicId} and ${existing}`);
    }
    usedKeys.set(objectKey, publicId);
    return {
      source: {
        provider: "cloudinary",
        publicId,
        originalUrl,
        assetFolder: String(resource.asset_folder ?? path.dirname(publicId)),
        filename: String(resource.filename ?? path.basename(publicId)),
        resourceType: String(resource.resource_type ?? "image"),
        format: String(resource.format ?? ""),
        bytes: Number(resource.bytes) || 0,
        version: (resource.version as string | number | null) ?? null,
      },
      identity,
      references: matches.map((m) => ({ ...m, confidence })),
      destination: {
        provider: "cloudflare-r2",
        bucket,
        objectKey,
        url: `${publicUrl.replace(/\/$/, "")}/${objectKey}`,
      },
      migration: {
        uploadStatus: "pending",
        verificationStatus: "pending",
        databaseUpdateStatus: matches.length ? "pending" : "skipped",
      },
    };
  });
}

function summarize(entries: ManifestEntry[]): Record<string, number> {
  const totals = {
    discovered: entries.length,
    confirmed: 0,
    uncertain: 0,
    unresolved: 0,
    sharedReferences: 0,
    uploaded: 0,
    verified: 0,
    databaseUpdated: 0,
    failed: 0,
  };
  for (const entry of entries) {
    const conf = entry.identity?.confidence ?? "unresolved";
    if (conf === "confirmed") totals.confirmed += 1;
    else if (conf === "uncertain") totals.uncertain += 1;
    else totals.unresolved += 1;
    if (entry.references.length > 1) totals.sharedReferences += 1;
    if (entry.migration.uploadStatus === "uploaded") totals.uploaded += 1;
    if (entry.migration.verificationStatus === "verified") totals.verified += 1;
    if (entry.migration.databaseUpdateStatus === "updated") totals.databaseUpdated += 1;
    if (entry.migration.uploadStatus === "failed" || entry.migration.databaseUpdateStatus === "failed") {
      totals.failed += 1;
    }
  }
  return totals;
}

async function writeReport(report: Report, tag: string): Promise<string> {
  await mkdir(WORK_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = path.join(WORK_DIR, `${tag}-${stamp}.json`);
  const jsonlPath = path.join(WORK_DIR, `${tag}-${stamp}.jsonl`);
  const mdPath = path.join(WORK_DIR, `${tag}-${stamp}.md`);
  await writeFile(jsonPath, JSON.stringify(report, null, 2));
  await writeFile(jsonlPath, report.entries.map((e) => JSON.stringify(e)).join("\n"));
  const lines = [
    `# Cloudinary → R2 mapping (${tag})`,
    "",
    `- Generated: ${report.generatedAt}`,
    `- Cloud: ${report.cloudName}`,
    `- Bucket: ${report.bucket}`,
    `- Totals: ${JSON.stringify(report.totals)}`,
    "",
    "| publicId | purpose | table.field | entityId | confidence | r2 key |",
    "|---|---|---|---|---|---|",
    ...report.entries.map((e) => {
      const idn = e.identity;
      return `| ${e.source.publicId} | ${idn?.purpose ?? "UNRESOLVED"} | ${idn ? `${idn.databaseModel}.${idn.databaseField}` : "-"} | ${idn?.entityId ?? "-"} | ${idn?.confidence ?? "unresolved"} | ${e.destination.objectKey} |`;
    }),
  ];
  await writeFile(mdPath, `${lines.join("\n")}\n`);
  return jsonPath;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

const REQUEST_TIMEOUT_MS = Number(process.env.MIGRATION_REQUEST_TIMEOUT_MS ?? 180_000) || 180_000;

async function downloadBuffer(url: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Download failed HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (isR2AccessDenied(error)) break;
      await sleep(400 * 2 ** i);
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

function accessDeniedHelp(bucket: string): string {
  return [
    `R2 Access Denied for bucket "${bucket}".`,
    "This is an R2 API token / bucket permission problem, not Cloudinary.",
    "Stop the run (Ctrl+C if it is still going), then in Cloudflare:",
    "  R2 → Manage R2 API Tokens → create Object Read & Write scoped to this bucket.",
    "Put that token's Access Key ID and Secret in R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY.",
    "R2_ACCOUNT_ID must be the account id from the S3 API endpoint, not the r2.dev hostname.",
    "If the bucket is EU/FedRAMP, set R2_JURISDICTION=eu (or the matching jurisdiction).",
  ].join("\n");
}

async function migrateUploads(entries: ManifestEntry[], concurrency: number): Promise<void> {
  const config = getR2Config();
  if (!config) throw new Error("R2 is not configured.");
  const client = createR2Client(config);
  console.log(`R2 endpoint ${r2S3Endpoint(config)} bucket=${config.bucket}`);
  const total = entries.length;
  let i = 0;
  let done = 0;
  let abort: Error | null = null;
  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (i < entries.length) {
      if (abort) return;
      const index = i;
      i += 1;
      const entry = entries[index];
      if (!entry) continue;
      const key = entry.destination.objectKey;
      try {
        let existing: { exists: boolean; contentLength?: number } = { exists: false };
        try {
          existing = await headR2Object({
            client,
            config,
            objectKey: key,
            timeoutMs: REQUEST_TIMEOUT_MS,
          });
        } catch (error) {
          if (!isR2AccessDenied(error)) throw error;
          // Write-capable tokens sometimes deny HeadObject; try PUT anyway.
        }
        if (existing.exists && existing.contentLength === entry.source.bytes) {
          entry.migration.uploadStatus = "uploaded";
          entry.migration.verificationStatus = "verified";
          done += 1;
          console.log(`${done}/${total} skipped ${key} (already on R2)`);
          continue;
        }
        const url = entry.source.originalUrl;
        if (!url) throw new Error(`Missing Cloudinary secure_url for ${entry.source.publicId}`);
        const body = await withRetry(() => downloadBuffer(url, REQUEST_TIMEOUT_MS));
        entry.migration.sha256 = createHash("sha256").update(body).digest("hex");
        const mime =
          entry.source.resourceType === "video"
            ? `video/${entry.source.format || "mp4"}`
            : entry.source.format === "pdf"
              ? "application/pdf"
              : `image/${entry.source.format || "jpeg"}`;
        await withRetry(() =>
          putR2Object({
            client,
            config,
            objectKey: key,
            body,
            contentType: mime,
            timeoutMs: REQUEST_TIMEOUT_MS,
          }),
        );
        let head: { exists: boolean } = { exists: true };
        try {
          head = await headR2Object({
            client,
            config,
            objectKey: key,
            timeoutMs: REQUEST_TIMEOUT_MS,
          });
        } catch (error) {
          if (!isR2AccessDenied(error)) throw error;
        }
        if (!head.exists) throw new Error("Upload did not create the R2 object.");
        entry.migration.uploadStatus = "uploaded";
        entry.migration.verificationStatus = "verified";
        done += 1;
        console.log(`${done}/${total} uploaded ${key}`);
      } catch (error) {
        entry.migration.uploadStatus = "failed";
        entry.migration.verificationStatus = "failed";
        entry.migration.error = error instanceof Error ? error.message : String(error);
        done += 1;
        console.error(`${done}/${total} failed ${key}: ${entry.migration.error}`);
        if (isR2AccessDenied(error)) {
          abort = new Error(accessDeniedHelp(config.bucket));
          return;
        }
      }
    }
  });
  await Promise.all(workers);
  if (abort) throw abort;
}

function replaceInValue(value: unknown, fromUrl: string, toUrl: string): unknown {
  if (typeof value === "string") {
    if (value === fromUrl) return toUrl;
    const parsedFrom = parseCloudinaryUrl(fromUrl);
    const parsedValue = parseCloudinaryUrl(value);
    if (parsedFrom && parsedValue && parsedFrom.publicId === parsedValue.publicId) return toUrl;
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => replaceInValue(item, fromUrl, toUrl));
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      next[key] = replaceInValue(child, fromUrl, toUrl);
    }
    return next;
  }
  return value;
}

function postgresHost(connectionString: string | undefined): string {
  if (!connectionString) return "(DATABASE_URL missing)";
  try {
    return new URL(connectionString).hostname || "(invalid DATABASE_URL)";
  } catch {
    return "(invalid DATABASE_URL)";
  }
}

function postgresConnectionString(raw: string | undefined): string {
  if (!raw) return "";
  try {
    const url = new URL(raw);
    url.searchParams.delete("channel_binding");
    return url.toString();
  } catch {
    return raw;
  }
}

function jsonParam(value: unknown): unknown {
  if (value && typeof value === "object") return JSON.stringify(value);
  return value;
}

function textArrayParam(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item));
}

function createPostgresPool(): pg.Pool {
  const connectionString = postgresConnectionString(process.env.DATABASE_URL);
  const neon = /neon\.tech/i.test(connectionString);
  return new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 10_000,
    ssl:
      neon || connectionString.includes("sslmode=")
        ? { rejectUnauthorized: false }
        : undefined,
  });
}

async function updateJsonField(
  client: pg.PoolClient,
  table: string,
  column: string,
  entityId: string,
  fromUrl: string,
  toUrl: string,
): Promise<void> {
  const { rows } = await client.query(
    `SELECT ${column} AS value FROM ${table} WHERE id = $1 FOR UPDATE`,
    [entityId],
  );
  const next = replaceInValue(rows[0]?.value, fromUrl, toUrl);
  await client.query(`UPDATE ${table} SET ${column} = $1::jsonb WHERE id = $2`, [jsonParam(next), entityId]);
}

async function updateTextArrayField(
  client: pg.PoolClient,
  table: string,
  column: string,
  entityId: string,
  fromUrl: string,
  toUrl: string,
): Promise<void> {
  const { rows } = await client.query(
    `SELECT ${column} AS value FROM ${table} WHERE id = $1 FOR UPDATE`,
    [entityId],
  );
  const next = replaceInValue(rows[0]?.value, fromUrl, toUrl);
  await client.query(`UPDATE ${table} SET ${column} = $1::text[] WHERE id = $2`, [
    textArrayParam(next),
    entityId,
  ]);
}

async function updateDatabase(pool: pg.Pool, entries: ManifestEntry[]): Promise<void> {
  const pending = entries.filter(
    (entry) =>
      entry.migration.uploadStatus === "uploaded" &&
      entry.migration.verificationStatus === "verified" &&
      entry.references.some((r) => r.confidence === "confirmed"),
  );
  console.log(`Updating ${pending.length} confirmed URL mappings (one transaction per asset)…`);
  let done = 0;
  const client = await pool.connect();
  try {
    await client.query("SET lock_timeout = '8s'");
    await client.query("SET statement_timeout = '30s'");
    for (const entry of entries) {
      if (entry.migration.uploadStatus !== "uploaded" || entry.migration.verificationStatus !== "verified") {
        continue;
      }
      const confirmed = entry.references.filter((r) => r.confidence === "confirmed");
      if (!confirmed.length) {
        entry.migration.databaseUpdateStatus = "skipped";
        continue;
      }
      try {
        await client.query("BEGIN");
        for (const ref of confirmed) {
          if (["images", "videos"].includes(ref.databaseField) && ref.databaseModel === "products") {
            await updateTextArrayField(
              client,
              "products",
              ref.databaseField,
              ref.entityId,
              ref.originalValue,
              entry.destination.url,
            );
          } else if (ref.databaseField === "verificationdocuments") {
            await updateJsonField(
              client,
              "shops",
              "verificationdocuments",
              ref.entityId,
              ref.originalValue,
              entry.destination.url,
            );
          } else if (ref.databaseModel === "disputes") {
            await updateJsonField(
              client,
              "disputes",
              ref.databaseField,
              ref.entityId,
              ref.originalValue,
              entry.destination.url,
            );
          } else if (ref.databaseModel === "order_events") {
            await updateJsonField(
              client,
              "order_events",
              "meta",
              ref.entityId,
              ref.originalValue,
              entry.destination.url,
            );
          } else if (ref.databaseField === "image_urls") {
            await updateJsonField(
              client,
              ref.databaseModel,
              "image_urls",
              ref.entityId,
              ref.originalValue,
              entry.destination.url,
            );
          } else {
            await client.query(
              `UPDATE ${ref.databaseModel} SET ${ref.databaseField} = $1 WHERE id = $2 AND ${ref.databaseField} = $3`,
              [entry.destination.url, ref.entityId, ref.originalValue],
            );
          }
        }
        await client.query("COMMIT");
        entry.migration.databaseUpdateStatus = "updated";
        done += 1;
        console.log(`${done}/${pending.length} updated ${entry.destination.objectKey}`);
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // ignore rollback errors after a failed BEGIN
        }
        entry.migration.databaseUpdateStatus = "failed";
        entry.migration.error = error instanceof Error ? error.message : String(error);
        done += 1;
        console.error(`${done}/${pending.length} failed ${entry.destination.objectKey}: ${entry.migration.error}`);
        throw error;
      }
    }
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const review = argFlag("review-mapping");
  const migrate = argFlag("migrate");
  const verify = argFlag("verify");
  const updateDb = argFlag("update-database");
  const dryRun =
    argFlag("dry-run") ||
    (process.env.MIGRATION_DRY_RUN === "true" && !migrate && !updateDb && !verify);
  const approved = argFlag("mapping-approved");
  const resume = argFlag("resume");
  const reportOnly = argFlag("report");
  const manifestPath = argValue("manifest");
  const concurrency = Number(process.env.MIGRATION_CONCURRENCY ?? 5) || 5;

  if (!updateDb || migrate || verify || dryRun) {
    configureCloudinary();
  }
  const r2 = getR2Config();
  if (!r2) throw new Error("R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_PUBLIC_URL are required.");

  console.log(`Connecting to Postgres at ${postgresHost(process.env.DATABASE_URL)}…`);
  const pool = createPostgresPool();

  try {
    let entries: ManifestEntry[];
    if ((resume || verify || updateDb || review || reportOnly) && manifestPath) {
      const raw = JSON.parse(await readFile(manifestPath, "utf8")) as Report;
      entries = raw.entries;
    } else {
      console.log("Discovering Cloudinary assets…");
      const resources = await listCloudinaryResources();
      console.log(`Found ${resources.length} Cloudinary assets. Scanning database references…`);
      const refs = await loadDatabaseReferences(pool);
      console.log(`Found ${refs.length} Cloudinary URL references in the database.`);
      entries = buildManifest(resources, refs, r2.bucket, r2.publicUrl);
    }

    const report: Report = {
      generatedAt: new Date().toISOString(),
      cloudName: process.env.CLOUDINARY_CLOUD_NAME ?? "",
      bucket: r2.bucket,
      publicUrl: r2.publicUrl,
      totals: summarize(entries),
      entries,
    };

    if (dryRun || review || reportOnly || !migrate && !updateDb && !verify) {
      const out = await writeReport(report, "dry-run");
      console.log(`Mapping report written to ${out}`);
      console.log(JSON.stringify(report.totals, null, 2));
      console.log("No uploads or database updates were performed.");
      return;
    }

    if (migrate) {
      console.log("Uploading to R2…");
      await migrateUploads(entries, concurrency);
      report.totals = summarize(entries);
      const out = await writeReport(report, "migrated");
      console.log(`Upload manifest written to ${out}`);
      console.log(JSON.stringify(report.totals, null, 2));
    }

    if (verify) {
      const client = createR2Client(r2);
      for (const entry of entries) {
        const head = await headR2Object({
          client,
          config: r2,
          objectKey: entry.destination.objectKey,
          timeoutMs: REQUEST_TIMEOUT_MS,
        });
        entry.migration.verificationStatus = head.exists ? "verified" : "failed";
        if (!head.exists) entry.migration.error = "Missing R2 object";
      }
      report.totals = summarize(entries);
      const out = await writeReport(report, "verified");
      console.log(`Verify report written to ${out}`);
    }

    if (updateDb) {
      if (!approved) {
        throw new Error("Refusing database updates without --mapping-approved.");
      }
      if (!manifestPath) {
        throw new Error("--update-database requires --manifest=/path/to/reviewed.json");
      }
      console.log("Rewriting Cloudinary URLs in the database…");
      await updateDatabase(pool, entries);
      report.totals = summarize(entries);
      const out = await writeReport(report, "database-updated");
      console.log(`Database update report written to ${out}`);
      console.log(JSON.stringify(report.totals, null, 2));
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
