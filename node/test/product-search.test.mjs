import test from "node:test";
import assert from "node:assert/strict";
import { interpretQuery, interpretQueryLocal, looksLikeRefinement, openaiConfigured } from "../dist/search/interpret.js";
import { rankProducts } from "../dist/search/rank.js";

const shoes = interpretQueryLocal("Show me shoes");

test("maps shoes and kicks to footwear synonyms", () => {
  assert.equal(shoes.category, "footwear");
  assert.ok(shoes.keywords.includes("sneakers"));
  const kicks = interpretQueryLocal("Kicks");
  assert.equal(kicks.subcategory, "sneakers");
  assert.ok(kicks.keywords.includes("trainers"));
});

test("maps broad clothing and school bags", () => {
  assert.equal(interpretQueryLocal("Female wears").gender, "women");
  assert.equal(interpretQueryLocal("Female wears").category, "clothing");
  assert.equal(interpretQueryLocal("I need a bag for school").subcategory, "backpacks");
  assert.equal(interpretQueryLocal("Things for my kitchen").category, "kitchen");
});

test("reads brand and price from the message", () => {
  const parsed = interpretQueryLocal("Nike shoes below 50000");
  assert.equal(parsed.brand, "Nike");
  assert.equal(parsed.priceMax, 50000);
  assert.equal(parsed.category, "footwear");
});

test("follow-up keeps the previous search and adds a filter", () => {
  assert.equal(looksLikeRefinement("Only Nike"), true);
  const next = interpretQueryLocal("Only Nike", shoes);
  assert.equal(next.intent, "refine");
  assert.equal(next.brand, "Nike");
  assert.equal(next.category, "footwear");
  const priced = interpretQueryLocal("Below ₦50,000", next);
  assert.equal(priced.priceMax, 50000);
  assert.equal(priced.brand, "Nike");
  const black = interpretQueryLocal("Show me black ones", priced);
  assert.equal(black.color, "black");
  assert.ok(black.keywords.includes("black"));
});

test("misspellings still produce keywords without the API", () => {
  const parsed = interpretQueryLocal("snekers");
  assert.ok(parsed.keywords.includes("snekers"));
});

test("missing API key keeps local interpretation", async () => {
  assert.equal(openaiConfigured({}), false);
  const parsed = await interpretQuery("shoes", null, {});
  assert.equal(parsed.category, "footwear");
});

test("natural language extracts brand, colour, size, and sneaker type", () => {
  const parsed = interpretQueryLocal("I need a black Nike sneaker, size 42");
  assert.equal(parsed.brand, "Nike");
  assert.equal(parsed.color, "black");
  assert.equal(parsed.category, "footwear");
  assert.equal(parsed.subcategory, "sneakers");
  assert.ok(parsed.keywords.includes("42"));
});

test("a description without the product name still maps to a category", () => {
  const parsed = interpretQueryLocal("I want a rechargeable standing fan for my room");
  assert.equal(parsed.category, "home appliances");
  assert.ok(parsed.keywords.includes("fan"));
});

test("a product that is not in the catalog still yields keywords", () => {
  const parsed = interpretQueryLocal("quantum banana telescope");
  assert.ok(parsed.keywords.includes("quantum"));
  assert.equal(parsed.intent, "product_search");
});

test("an empty description is not a search", () => {
  assert.equal(interpretQueryLocal("   ").intent, "other");
});

test("invalid OpenAI JSON falls back to local interpretation", async () => {
  const parsed = await interpretQuery("shoes", null, { OPENAI_API_KEY: "test" }, async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: "not-json" } }] }),
  }));
  assert.equal(parsed.category, "footwear");
});

test("structured OpenAI output supplies category and attributes", async () => {
  const parsed = await interpretQuery("charge my phone", null, { OPENAI_API_KEY: "test" }, async () => ({
    ok: true,
    json: async () => ({
      choices: [{
        message: {
          content: JSON.stringify({
            intent: "product_search",
            category_keywords: ["Gadgets & Phone Accessories"],
            product_keywords: ["wireless charger"],
            subcategory_keywords: ["Phone Accessories"],
            brand: null,
            attributes: { color: "white" },
          }),
        },
      }],
    }),
  }));
  assert.equal(parsed.category, "Gadgets & Phone Accessories");
  assert.equal(parsed.subcategory, "Phone Accessories");
  assert.ok(parsed.keywords.includes("wireless charger"));
  assert.equal(parsed.color, "white");
});

test("ranking keeps the closer product and drops a weak match", () => {
  const query = interpretQueryLocal("black Nike sneaker size 42");
  const ranked = rankProducts(query, [
    { name: "Office Chair", description: "A chair", category: "furniture", subcategory: "chairs", brand: null, specifications: "{}" },
    { name: "Nike Black Sneakers", description: "Running sneaker", category: "footwear & accessories", subcategory: "sneakers", brand: "Nike", specifications: '{"size":"42","color":"black"}' },
    { name: "Plain Slides", description: "slides", category: "footwear & accessories", subcategory: "slides", brand: null, specifications: "{}" },
  ], 0.3, 10);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].name, "Nike Black Sneakers");
  assert.ok(ranked[0].matchedFields.includes("brand"));
  assert.equal(ranked.some((product) => product.name === "Office Chair"), false);
  assert.equal(rankProducts(query, [], 0.3, 10).length, 0);
});

test("OpenAI failure falls back to local interpretation", async () => {
  const parsed = await interpretQuery("shoes", null, { OPENAI_API_KEY: "test" }, async () => {
    throw new Error("offline");
  });
  assert.equal(parsed.category, "footwear");
});
