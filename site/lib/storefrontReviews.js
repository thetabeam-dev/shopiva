import { query } from "../app/api/lib/database";

const MIN_COMMENT_LENGTH = 24;
const MAX_COMMENT_LENGTH = 260;

/**
 * Public-safe reviewer label: first name plus last initial ("Ada O.").
 * @param {unknown} fname
 * @param {unknown} lname
 * @returns {string}
 */
function reviewerLabel(fname, lname) {
  const first = String(fname ?? "").trim();
  const last = String(lname ?? "").trim();
  if (!first) return "DeeDyte shopper";
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first;
}

/**
 * Candidate reviews are collapsed to one per reviewer (their highest-rated,
 * then most recent) before the final ordering and limit are applied.
 */
const REVIEWS_SQL = `
  SELECT id, rating, comment, fname, lname, city, state, created_at
  FROM (
    SELECT DISTINCT ON (reviewer_key)
      id, rating, comment, fname, lname, city, state, created_at
    FROM (
    SELECT
      COALESCE('user-' || u.id::text, 'review-' || r.id::text) AS reviewer_key,
      'shop-' || r.id::text AS id,
      r.rating,
      BTRIM(r.comment) AS comment,
      u.fname,
      u.lname,
      CASE WHEN jsonb_typeof(u.location) = 'object' THEN NULLIF(BTRIM(u.location->>'city'), '') END AS city,
      CASE WHEN jsonb_typeof(u.location) = 'object' THEN NULLIF(BTRIM(u.location->>'state'), '') END AS state,
      r.created_at
    FROM shop_reviews r
    LEFT JOIN users u ON u.id::text = r.reviewer_id::text
    WHERE r.is_hidden IS NOT TRUE
    UNION ALL
    SELECT
      COALESCE('user-' || u.id::text, 'review-p' || pr.id::text) AS reviewer_key,
      'product-' || pr.id::text AS id,
      pr.rating,
      BTRIM(pr.comment) AS comment,
      u.fname,
      u.lname,
      CASE WHEN jsonb_typeof(u.location) = 'object' THEN NULLIF(BTRIM(u.location->>'city'), '') END AS city,
      CASE WHEN jsonb_typeof(u.location) = 'object' THEN NULLIF(BTRIM(u.location->>'state'), '') END AS state,
      pr.created_at
    FROM product_reviews pr
    LEFT JOIN users u ON u.id::text = pr.user_id::text
    ) all_reviews
    WHERE rating >= 4
      AND comment IS NOT NULL
      AND LENGTH(comment) BETWEEN ${MIN_COMMENT_LENGTH} AND ${MAX_COMMENT_LENGTH}
    ORDER BY reviewer_key, rating DESC, created_at DESC
  ) one_per_reviewer
  ORDER BY rating DESC, created_at DESC
  LIMIT $1
`;

/**
 * Recent positive buyer reviews for the homepage. Only the reviewer's first
 * name, last initial and city/state are exposed.
 *
 * @param {{ limit?: number }} [options]
 * @returns {Promise<Array<{ id: string, rating: number, comment: string, name: string, location: string }>>}
 */
export async function listHomeTestimonials({ limit = 9 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 9, 1), 24);
  try {
    const result = await query(REVIEWS_SQL, [safeLimit]);
    return result.rows.map((row) => ({
      id: String(row.id),
      rating: Number(row.rating) || 5,
      comment: String(row.comment ?? ""),
      name: reviewerLabel(row.fname, row.lname),
      location: [row.city, row.state].filter(Boolean).join(", "),
    }));
  } catch (error) {
    console.error("Homepage testimonials lookup failed:", error);
    return [];
  }
}
