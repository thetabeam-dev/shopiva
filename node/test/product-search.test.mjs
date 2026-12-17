import test from "node:test";
import assert from "node:assert/strict";
import { interpretQuery, interpretQueryLocal, looksLikeRefinement, openaiConfigured } from "../dist/search/interpret.js";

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

test("OpenAI failure falls back to local interpretation", async () => {
  const parsed = await interpretQuery("shoes", null, { OPENAI_API_KEY: "test" }, async () => {
    throw new Error("offline");
  });
  assert.equal(parsed.category, "footwear");
});
