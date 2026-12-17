export type ParsedQuery = {
  intent: "product_search" | "refine" | "other";
  category: string | null;
  subcategory: string | null;
  keywords: string[];
  brand: string | null;
  gender: string | null;
  color: string | null;
  priceMin: number | null;
  priceMax: number | null;
};

export type SearchContext = ParsedQuery;

const SYNONYMS: Record<string, { category: string; subcategory?: string; keywords: string[] }> = {
  shoes: { category: "footwear", keywords: ["shoes", "footwear", "sneakers"] },
  kicks: { category: "footwear", subcategory: "sneakers", keywords: ["kicks", "sneakers", "trainers", "footwear"] },
  sneakers: { category: "footwear", subcategory: "sneakers", keywords: ["sneakers", "trainers", "shoes"] },
  slippers: { category: "footwear", subcategory: "slippers", keywords: ["slippers", "footwear", "slides"] },
  clothes: { category: "clothing", keywords: ["clothes", "clothing", "apparel"] },
  wear: { category: "clothing", keywords: ["wear", "wears", "clothing", "apparel"] },
  wedding: { category: "clothing", keywords: ["wedding", "occasion", "clothing"] },
  kitchen: { category: "kitchen", keywords: ["kitchen", "cookware", "utensils"] },
  bag: { category: "bags", keywords: ["bag", "bags", "backpack"] },
  school: { category: "bags", subcategory: "backpacks", keywords: ["school", "bag", "backpack"] },
  phone: { category: "mobile accessories", keywords: ["phone", "mobile", "accessories"] },
  charger: { category: "mobile accessories", keywords: ["charger", "wireless charger", "charging"] },
  fan: { category: "home appliances", keywords: ["fan", "standing fan"] },
};

const EMPTY: ParsedQuery = {
  intent: "other",
  category: null,
  subcategory: null,
  keywords: [],
  brand: null,
  gender: null,
  color: null,
  priceMin: null,
  priceMax: null,
};

function money(value: string): number | null {
  const digits = value.replace(/[^\d.]/g, "");
  const amount = Number(digits);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

export function looksLikeRefinement(text: string): boolean {
  return /^(?:only|just)\s+\w+|^(?:below|under|less than)\b|\b(?:black|white|red|blue|green|brown|pink|gold|silver)\b/i.test(text.trim());
}

export function interpretQueryLocal(text: string, previous?: SearchContext | null): ParsedQuery {
  const raw = text.trim();
  const lower = raw.toLowerCase();
  if (!raw) return { ...EMPTY };

  if (previous && looksLikeRefinement(raw)) {
    const next: ParsedQuery = { ...previous, intent: "refine", keywords: [...previous.keywords] };
    const brand = raw.match(/^(?:only|just)\s+([a-z0-9][a-z0-9 &\-]{1,40})$/i);
    if (brand?.[1]) next.brand = brand[1].trim();
    const max = raw.match(/(?:below|under|less than)\s+[^\d]*([\d][\d,]*(?:\.\d+)?)/i);
    if (max?.[1]) next.priceMax = money(max[1]);
    const min = raw.match(/(?:above|over|from)\s+[^\d]*([\d][\d,]*(?:\.\d+)?)/i);
    if (min?.[1]) next.priceMin = money(min[1]);
    const color = raw.match(/\b(black|white|red|blue|green|brown|pink|gold|silver)\b/i);
    if (color?.[1]) {
      next.color = color[1].toLowerCase();
      if (!next.keywords.includes(next.color)) next.keywords.push(next.color);
    }
    return next;
  }

  const gender = /\b(women|woman|female|ladies)\b/i.test(lower)
    ? "women"
    : /\b(men|man|male)\b/i.test(lower)
      ? "men"
      : null;
  let category: string | null = null;
  let subcategory: string | null = null;
  const keywords = new Set<string>();
  for (const [word, mapped] of Object.entries(SYNONYMS)) {
    const stem = word.endsWith("s") ? word.slice(0, -1) : word;
    if (new RegExp(`\\b${stem}s?\\b`, "i").test(lower)) {
      category = mapped.category;
      subcategory = mapped.subcategory ?? subcategory;
      for (const keyword of mapped.keywords) keywords.add(keyword);
    }
  }
  const brand = raw.match(/\b(?:nike|adidas|puma|samsung|apple|gucci|zara)\b/i)?.[0] ?? null;
  const color = lower.match(/\b(black|white|red|blue|green|brown|pink|gold|silver)\b/)?.[1] ?? null;
  const size = raw.match(/\bsize\s*(\d{1,3})\b/i)?.[1] ?? null;
  if (color) keywords.add(color);
  if (size) keywords.add(size);
  const priceMax = raw.match(/(?:below|under|less than)\s+[^\d]*([\d][\d,]*)/i);
  const priceMin = raw.match(/(?:above|over|from)\s+[^\d]*([\d][\d,]*)/i);
  if (keywords.size === 0) {
    const tokens = lower.split(/[^a-z0-9]+/).filter((token) => token.length > 2);
    for (const token of tokens) keywords.add(token);
  }
  if (keywords.size === 0 && !category) return { ...EMPTY };
  return {
    intent: "product_search",
    category,
    subcategory,
    keywords: [...keywords],
    brand: brand ? `${brand.charAt(0).toUpperCase()}${brand.slice(1).toLowerCase()}` : null,
    gender,
    color,
    priceMin: priceMin?.[1] ? money(priceMin[1]) : null,
    priceMax: priceMax?.[1] ? money(priceMax[1]) : null,
  };
}

export function openaiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.OPENAI_API_KEY?.trim());
}

export async function interpretQuery(
  text: string,
  previous?: SearchContext | null,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<ParsedQuery> {
  const local = interpretQueryLocal(text, previous);
  const key = env.OPENAI_API_KEY?.trim();
  if (!key || local.intent === "refine") return local;
  const model = env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
  try {
    const response = await fetchImpl("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Convert a shopping message into JSON. Fields: intent (product_search or other), category, subcategory, keywords, product_keywords, category_keywords, subcategory_keywords, additional_keywords, brand, gender, color, attributes (object, only values stated by the buyer, such as color and size), price_min, price_max. Use null or [] when unknown. Never invent product ids or claim a product exists.",
          },
          { role: "user", content: text },
        ],
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return local;
    const body = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const parsed = JSON.parse(body.choices?.[0]?.message?.content ?? "{}") as Record<string, unknown>;
    const strings = (value: unknown): string[] => (
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
        : []
    );
    const attributes = parsed.attributes && typeof parsed.attributes === "object"
      ? parsed.attributes as Record<string, unknown>
      : {};
    const color = typeof parsed.color === "string"
      ? parsed.color
      : typeof attributes.color === "string"
        ? attributes.color
        : local.color;
    const size = typeof attributes.size === "string" ? attributes.size : null;
    const fromModel = [
      ...strings(parsed.keywords),
      ...strings(parsed.product_keywords),
      ...strings(parsed.subcategory_keywords),
      ...strings(parsed.additional_keywords),
      ...(size ? [size] : []),
      ...(color ? [color] : []),
    ];
    const keywords = fromModel.length ? [...new Set(fromModel)] : local.keywords;
    if (keywords.length === 0 && local.keywords.length === 0) return local;
    return {
      intent: parsed.intent === "other" ? "other" : "product_search",
      category: typeof parsed.category === "string"
        ? parsed.category
        : strings(parsed.category_keywords)[0] ?? local.category,
      subcategory: typeof parsed.subcategory === "string"
        ? parsed.subcategory
        : strings(parsed.subcategory_keywords)[0] ?? local.subcategory,
      keywords: keywords.length ? keywords : local.keywords,
      brand: typeof parsed.brand === "string" ? parsed.brand : local.brand,
      gender: typeof parsed.gender === "string" ? parsed.gender : local.gender,
      color,
      priceMin: typeof parsed.price_min === "number" ? parsed.price_min : local.priceMin,
      priceMax: typeof parsed.price_max === "number" ? parsed.price_max : local.priceMax,
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: "search.interpret_failed",
      error: error instanceof Error ? error.message : "openai failed",
    }));
    return local;
  }
}
