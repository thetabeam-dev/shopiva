import type { ParsedQuery } from "./interpret.js";

export type RankableProduct = {
  name: string;
  description?: string | null;
  category?: string | null;
  subcategory?: string | null;
  brand?: string | null;
  specifications?: string | null;
};

export type RankedMatch = {
  score: number;
  matchedFields: string[];
};

function has(value: string | null | undefined, needle: string | null | undefined): boolean {
  if (!value || !needle) return false;
  return value.toLowerCase().includes(needle.toLowerCase());
}

/** Score one database product against an interpreted buyer query. Score is 0–1. */
export function relevanceScore(query: ParsedQuery, product: RankableProduct): RankedMatch {
  const matched = new Set<string>();
  let score = 0;
  const keywords = query.keywords.filter((keyword) => keyword.trim().length > 1);

  if (keywords.some((keyword) => has(product.name, keyword))) {
    score += 0.35;
    matched.add("name");
  }
  if (keywords.some((keyword) => has(product.description, keyword))) {
    score += 0.2;
    matched.add("description");
  }
  if (query.category && (has(product.category, query.category) || keywords.some((keyword) => has(product.category, keyword)))) {
    score += 0.15;
    matched.add("category");
  }
  if (query.subcategory && (has(product.subcategory, query.subcategory) || keywords.some((keyword) => has(product.subcategory, keyword)))) {
    score += 0.15;
    matched.add("subcategory");
  }
  if (query.brand && has(product.brand, query.brand)) {
    score += 0.25;
    matched.add("brand");
  }
  if (query.color && (has(product.name, query.color) || has(product.description, query.color) || has(product.specifications, query.color))) {
    score += 0.1;
    matched.add("color");
  }
  const size = keywords.find((keyword) => /^\d{2}$/.test(keyword));
  if (size && (has(product.name, size) || has(product.specifications, size) || has(product.description, size))) {
    score += 0.1;
    matched.add("size");
  }

  return { score: Math.min(1, Number(score.toFixed(2))), matchedFields: [...matched] };
}

export function rankProducts<T extends RankableProduct>(
  query: ParsedQuery,
  products: T[],
  minimum = Number(process.env.SEARCH_MIN_RELEVANCE ?? 0.15),
  limit = Number(process.env.SEARCH_MAX_RESULTS ?? 10),
): Array<T & RankedMatch> {
  return products
    .map((product) => ({ ...product, ...relevanceScore(query, product) }))
    .filter((product) => product.score >= minimum)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
}
