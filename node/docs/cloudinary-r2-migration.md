# Cloudinary → Cloudflare R2 media

New uploads use **Cloudflare R2 only**. Cloudinary remains available for:

1. The migration CLI (`src/scripts/migrate-cloudinary-to-r2.ts`)
2. Deleting **legacy** Cloudinary URLs still stored in the database after a replace

## Inventory (live upload folders)

| Purpose | Upload folder convention | Database |
|---|---|---|
| User profile photo | `users/avatars/user-{id}` | `users.photo` |
| Shop logo | `shops/{shopId}/logo` | `shops.logo` |
| Shop banner | `shops/{shopId}/banner` | `shops.banner` |
| Shop KYC docs | `deedyte/verification` | `shops.verificationdocuments` (JSONB `.*.url`) |
| Product images / videos | `{productId}` | `products.images[]`, `products.thumbnail_url`, `products.videos[]` |
| Dispute evidence | `disputes/user-{id}` | `disputes.metadata`, `disputes.response` JSONB |
| Delivery proof | `orders/delivery/user-{id}` | `order_events.meta` JSONB |

Upload path: controllers → `utils/cloudinary.ts` (compatibility facade) → `media/storage.ts` → R2.

Site entrepreneur verification: `site/app/api/upload/verification` → `site/lib/r2.ts` → same folder `deedyte/verification`.

## Environment

```env
R2_ACCOUNT_ID=
R2_BUCKET_NAME=deedyte
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_PUBLIC_URL=https://pub-xxxxxxxx.r2.dev
# Optional:
R2_ENDPOINT=https://<accountid>.r2.cloudflarestorage.com
R2_JURISDICTION=eu
```

Set the same `R2_*` values on the Node API **and** the Next.js site (server-only; never `NEXT_PUBLIC_` for keys).

## Migration CLI

```bash
npm run media:dry-run
npm run media:migrate
# Logs each file; HEAD / download / PUT timeout defaults to 180s (MIGRATION_REQUEST_TIMEOUT_MS)

npx dotenv-cli -e ./.env -o -- npx tsx src/scripts/migrate-cloudinary-to-r2.ts \
  --verify --manifest=./.migration/cloudinary-r2/migrated-TIMESTAMP.json

# After Neon backup:
npx dotenv-cli -e ./.env -o -- npx tsx src/scripts/migrate-cloudinary-to-r2.ts \
  --update-database --mapping-approved \
  --manifest=./.migration/cloudinary-r2/migrated-TIMESTAMP.json
```

Resume failed PUTs: `--resume --migrate --manifest=...`

## Image transforms

Cloudinary used `{ width: 1000, height: 1000, crop: 'limit', quality: 'auto' }` on upload. R2 stores originals. OG WhatsApp crops still apply **only** to remaining Cloudinary URLs. For R2, enable Cloudflare Image Resizing on the public media host when you need on-the-fly crops.

## Rollback

Keep Cloudinary live for legacy URLs. Restore a pre-update DB snapshot to point rows back at Cloudinary. Do not delete Cloudinary assets as part of cutover.
