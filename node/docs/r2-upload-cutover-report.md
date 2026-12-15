# R2 upload cutover report

Date: 2026-12-13

## Audit — Cloudinary upload implementations discovered

| # | Location | Category | Status |
|---|---|---|---|
| 1 | `node/src/utils/cloudinary.ts` → `media/storage.ts` | Central upload/delete facade | **R2 writes**; Cloudinary delete for legacy URLs only |
| 2 | `node/src/controllers/userPhotoUpload.ts` | User profile | Via facade → R2 |
| 3 | `node/src/controllers/business/shopMediaUpload.ts` | Shop logo/banner | Via facade → R2 |
| 4 | `node/src/controllers/business/productImageUpload.ts` | Product image/video + delete | Via facade → R2 |
| 5 | `node/src/controllers/buyer/disputeEvidenceUpload.ts` | Dispute evidence | Via facade → R2 |
| 6 | `node/src/controllers/business/deliveryEvidenceUpload.ts` | Delivery proof | Via facade → R2 |
| 7 | `node/src/controllers/business/shopVerification.ts` | Shop KYC docs | Direct `uploadMediaFile` → R2 |
| 8 | `site/app/api/upload/verification/route.ts` | Entrepreneur KYC (Next.js) | **Migrated** to `site/lib/r2.ts` |
| 9 | `node/src/scripts/migrate-cloudinary-to-r2.ts` | One-time migration | Keeps Cloudinary Admin API (intentional) |
| 10 | `node/src/config/cloudinary.ts` | Unused initializer | Leftover; not on request path |

**Total upload implementations discovered:** 8 live request paths + 1 migration CLI  
**Migrated to R2 for new writes:** 8/8 request paths  
**Cloudinary upload fallback removed:** yes (`storage.uploadMediaFile` requires R2)

## Frontend / mobile

| Surface | Change |
|---|---|
| React Native (`deedyte`) | No UI change. Still posts multipart to Node upload routes. Comments updated. |
| Next.js entrepreneur verification | Same FormData UX; server now PUTs to R2 |
| Next.js marketing video (`Free.js`) | Hardcoded URL → R2 public object |
| Next.js `/api/logo` | Fetches migrated R2 object |
| OG helper (`app/[id]/page.js`) | Cloudinary transform only on Cloudinary hosts; R2 uses raw URL |

**Frontend integrations updated:** 4 (verification route, logo, Free.js video, OG helper)  
**Mobile integrations updated:** 0 code paths (API clients already hit Node; comments only)  
**Backend integrations updated:** 7 controllers + storage + r2 config  

## Deletion / replacement

| Workflow | Behavior |
|---|---|
| User photo replace | Deletes previous R2 or legacy Cloudinary URL, then uploads to R2 |
| Shop logo/banner replace | Same |
| Product media delete | R2 key from public URL, or Cloudinary destroy for legacy |

## Remaining Cloudinary dependencies

- `cloudinary` npm package on Node (legacy delete + migration CLI)
- `cloudinary` / `@cloudinary/*` on site (unused by upload route after cutover; safe to remove in a follow-up)
- Migration script Admin API listing
- Possible leftover Cloudinary URLs in DB until migration resume completes (2 large videos) and unresolved orphans

## Folder / naming preservation

Unchanged: `users/avatars/user-{id}`, `shops/{id}/logo|banner`, `deedyte/verification`, product folder = productId, `disputes/user-{id}`, `orders/delivery/user-{id}`. Object keys remain `{folder}/{uuid}.{ext}`.

## Tests

- Added `node/test/media-r2.test.mjs` (object key folders, env/config, endpoint override)
- No existing upload integration test harness against a live bucket

## Outstanding

1. Resume migrate for 2 large videos (timeout now 180s default), then one more `--update-database` for product 139.
2. Optional: remove unused `cloudinary` deps from `site/package.json`.
3. Optional: Cloudflare Image Resizing for OG crops on R2 URLs.
4. Ensure Vercel/site env has the same `R2_*` secrets as Node.
