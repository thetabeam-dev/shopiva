import test from "node:test";
import assert from "node:assert/strict";
import { constants, createCipheriv, generateKeyPairSync, publicEncrypt, randomBytes } from "node:crypto";
import { collectProductTypes, parseProductTypes, subcategoryId, subcategoryTitle } from "../dist/whatsapp/flowCatalog.js";
import { decryptFlowRequest, encryptFlowResponse } from "../dist/whatsapp/flows.js";
import { handleFlowDataExchange } from "../dist/whatsapp/flowEndpoint.js";

const footwear = {
  male: ["sneakers", "formal shoes", "loafers", "boots", "sandals", "slides", "slippers"],
  female: ["sneakers", "heels", "flats", "loafers", "sandals", "wedges"],
  unisex: ["sneakers", "sandals", "slides", "clogs"],
};

const apparel = {
  male: ["t-shirts", "polo shirts", "hoodies", "trousers", "handbags"],
  female: ["t-shirts", "gowns", "skirts", "handbags", "backpacks"],
  unisex: ["t-shirts", "wallets"],
};

function catalog(productType = footwear) {
  return {
    categories: async () => [
      { id: "16", title: "Footwear & Accessories" },
      { id: "1", title: "Apparel & Accessories" },
    ],
    subcategories: async (id) => {
      if (id === "16") {
        return {
          categoryId: "16",
          categoryName: "Footwear & Accessories",
          subcategories: parseProductTypes(productType),
        };
      }
      if (id === "1") {
        return {
          categoryId: "1",
          categoryName: "Apparel & Accessories",
          subcategories: parseProductTypes(apparel),
        };
      }
      if (id === "9") {
        return { categoryId: "9", categoryName: "Empty", subcategories: [] };
      }
      return null;
    },
  };
}

test("extracts every nested footwear type and drops duplicates", () => {
  const options = parseProductTypes(footwear);
  const titles = options.map((option) => option.title);
  assert.ok(titles.includes("Sneakers"));
  assert.ok(titles.includes("Formal Shoes"));
  assert.ok(titles.includes("Heels"));
  assert.ok(titles.includes("Wedges"));
  assert.ok(titles.includes("Clogs"));
  assert.equal(titles.filter((title) => title === "Sneakers").length, 1);
  assert.equal(titles.includes("Male"), false);
  assert.equal(subcategoryId("Formal Shoes"), "formal-shoes");
});

test("parses a JSON string and an object the same way", () => {
  const fromObject = parseProductTypes(apparel);
  const fromString = parseProductTypes(JSON.stringify(apparel));
  assert.deepEqual(fromString, fromObject);
  assert.ok(fromObject.some((option) => option.title === "Polo Shirts"));
  assert.ok(fromObject.some((option) => option.title === "Handbags"));
  assert.ok(fromObject.some((option) => option.title === "Backpacks"));
});

test("INIT returns every category", async () => {
  const response = await handleFlowDataExchange({
    action: "INIT",
    flow_token: "shop-1",
  }, catalog());
  assert.equal(response.screen, "CATEGORY_SELECTION");
  assert.equal(response.data.categories.length, 2);
});

test("empty category list is still a valid screen", async () => {
  const response = await handleFlowDataExchange({
    action: "INIT",
    flow_token: "shop-1",
  }, { categories: async () => [], subcategories: async () => null });
  assert.deepEqual(response.data.categories, []);
});

test("category selection returns all subcategories", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { category_id: "16" },
  }, catalog());
  assert.equal(response.screen, "SUBCATEGORY_SELECTION");
  assert.equal(response.data.category_name, "Footwear & Accessories");
  assert.ok(response.data.subcategories.length > 5);
});

test("invalid category and empty product types return an error screen", async () => {
  const missing = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { category_id: "404" },
  }, catalog());
  assert.match(missing.data.error_message, /not available/);
  const empty = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { category_id: "9" },
  }, catalog());
  assert.match(empty.data.error_message, /no product types/);
});

test("invalid flow token and invalid subcategory are rejected", async () => {
  const token = await handleFlowDataExchange({ action: "INIT", flow_token: "" }, catalog());
  assert.match(token.data.error_message, /not valid/);
  const bad = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { category_id: "16", subcategory_id: "not-a-type" },
  }, catalog());
  assert.match(bad.data.error_message, /Choose a product type/);
  assert.equal(subcategoryTitle(parseProductTypes(footwear), "sneakers"), "Sneakers");
});

test("SEARCH is not handled by the category endpoint", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "SELECT_SHOPPING_METHOD", shopping_option: "SEARCH" },
  }, catalog());
  assert.equal(response.screen, "WELCOME");
  assert.match(response.data.error_message, /search screen/);
});

test("CATEGORY opens the category list", async () => {
  const response = await handleFlowDataExchange({
    action: "SELECT_SHOPPING_METHOD",
    shopping_option: "CATEGORY",
    flow_token: "shop-1",
  }, catalog());
  assert.equal(response.screen, "CATEGORY_SELECTION");
  assert.equal(response.data.categories.length, 2);
  const empty = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "SELECT_SHOPPING_METHOD", shopping_option: "CATEGORY" },
  }, { categories: async () => [], subcategories: async () => null });
  assert.deepEqual(empty, { screen: "CATEGORY_SELECTION", data: { categories: [] } });
});

test("an unknown shopping option stays on welcome", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "SELECT_SHOPPING_METHOD" },
  }, catalog());
  assert.equal(response.screen, "WELCOME");
  assert.match(response.data.error_message, /search or shop by category/);
});

test("GET_SUBCATEGORIES still returns product types", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_SUBCATEGORIES", category_id: "16" },
  }, catalog());
  assert.equal(response.screen, "SUBCATEGORY_SELECTION");
  assert.equal(response.data.category_id, "16");
  assert.ok(response.data.subcategories.length > 5);
});

test("encrypted Flow payload round-trips", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const aesKey = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-128-gcm", aesKey, iv);
  const plaintext = Buffer.from(JSON.stringify({ action: "ping" }));
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  const encryptedKey = publicEncrypt({
    key: publicKey,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: "sha256",
  }, aesKey);
  const decrypted = decryptFlowRequest({
    encrypted_aes_key: encryptedKey.toString("base64"),
    encrypted_flow_data: encrypted.toString("base64"),
    initial_vector: iv.toString("base64"),
  }, privateKey);
  assert.deepEqual(decrypted.decryptedBody, { action: "ping" });
  const response = encryptFlowResponse({ data: { status: "active" } }, decrypted.aesKey, decrypted.initialVector);
  assert.equal(typeof response, "string");
  assert.ok(response.length > 10);
});

test("collectProductTypes walks nested arrays", () => {
  const titles = [...collectProductTypes({ beauty: { "skin care": ["serum", "serum"] } }).values()];
  assert.deepEqual(titles.sort(), ["Beauty", "Serum", "Skin Care"]);
});
