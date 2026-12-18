/**
 * Replace video product thumbnails with the first available image.
 *
 * Dry run (default):
 *   npx dotenv-cli -e .env -- npx tsx src/scripts/repair-product-thumbnails.ts
 * Apply:
 *   npx dotenv-cli -e .env -- npx tsx src/scripts/repair-product-thumbnails.ts --apply
 *
 * Updates only products.thumbnail_url. The images column is left unchanged.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { db } from "../config/database.js";
import {
  classifyMediaUrl,
  isUsableMediaUrl,
  selectProductThumbnail,
  type MediaKind,
} from "../media/productThumbnail.js";

type ProductMediaRow = {
  id: number;
  thumbnail_url: string | null;
  images: unknown;
};

type AuditChange = {
  productId: number;
  oldThumbnailUrl: string;
  newThumbnailUrl: string;
};

type AuditSkip = {
  productId: number;
  thumbnailUrl: string;
  reason: string;
};

const apply = process.argv.includes("--apply");

function imageList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.map((item) => (typeof item === "string" ? item : ""));
}

async function mimeKind(url: string): Promise<MediaKind> {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    const mime = response.headers.get("content-type") ?? "";
    if (mime.toLowerCase().startsWith("image/")) return "image";
    if (mime.toLowerCase().startsWith("video/")) return "video";
  } catch {
    return "unknown";
  }
  return "unknown";
}

async function confirmedKind(url: string): Promise<MediaKind> {
  const fromUrl = classifyMediaUrl(url);
  if (fromUrl !== "unknown") return fromUrl;
  return mimeKind(url);
}

async function firstConfirmedImage(images: string[]): Promise<string | null> {
  for (const url of images) {
    if (!url || !isUsableMediaUrl(url)) continue;
    if ((await confirmedKind(url)) === "image") return url;
  }
  return null;
}

async function main(): Promise<void> {
  const pool = await db();
  const { rows } = await pool.query<ProductMediaRow>(
    `SELECT id, thumbnail_url, images FROM products ORDER BY id`,
  );

  const changes: AuditChange[] = [];
  const skippedNoImage: AuditSkip[] = [];
  const failures: AuditSkip[] = [];
  let videoThumbnails = 0;

  for (const row of rows) {
    try {
      const thumbnail = String(row.thumbnail_url ?? "").trim();
      if (!thumbnail) {
        failures.push({ productId: row.id, thumbnailUrl: "", reason: "missing thumbnail_url" });
        continue;
      }
      const images = imageList(row.images);
      if (!images) {
        failures.push({ productId: row.id, thumbnailUrl: thumbnail, reason: "images is not an array" });
        continue;
      }

      const thumbnailKind = await confirmedKind(thumbnail);
      if (thumbnailKind !== "video") continue;
      videoThumbnails += 1;

      const replacement = (await firstConfirmedImage(images)) ?? selectProductThumbnail(images);
      const replacementKind = replacement ? await confirmedKind(replacement) : "unknown";
      if (!replacement || replacementKind !== "image") {
        skippedNoImage.push({
          productId: row.id,
          thumbnailUrl: thumbnail,
          reason: "no valid image in images",
        });
        continue;
      }
      if (replacement === thumbnail) {
        skippedNoImage.push({
          productId: row.id,
          thumbnailUrl: thumbnail,
          reason: "selected image matches the current thumbnail",
        });
        continue;
      }

      changes.push({
        productId: row.id,
        oldThumbnailUrl: thumbnail,
        newThumbnailUrl: replacement,
      });

      if (apply) {
        const updated = await pool.query(
          `UPDATE products
           SET thumbnail_url = $1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $2 AND thumbnail_url = $3`,
          [replacement, row.id, thumbnail],
        );
        if ((updated.rowCount ?? 0) !== 1) {
          failures.push({
            productId: row.id,
            thumbnailUrl: thumbnail,
            reason: "thumbnail changed before update",
          });
          changes.pop();
        }
      }
    } catch (error) {
      failures.push({
        productId: row.id,
        thumbnailUrl: String(row.thumbnail_url ?? ""),
        reason: error instanceof Error ? error.message : "inspection failed",
      });
    }
  }

  const report = {
    mode: apply ? "apply" : "dry-run",
    inspected: rows.length,
    videoThumbnails,
    replaced: changes.length,
    skippedNoImage: skippedNoImage.length,
    failures: failures.length,
    changes,
    skipped: skippedNoImage,
    failed: failures,
  };

  const reportDir = path.resolve("reports");
  await mkdir(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, `product-thumbnail-cleanup-${report.mode}.json`);
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ...report, reportPath }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
