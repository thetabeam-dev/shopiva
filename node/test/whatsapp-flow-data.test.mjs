import test from "node:test";
import assert from "node:assert/strict";
import { constants, createCipheriv, generateKeyPairSync, publicEncrypt, randomBytes } from "node:crypto";
import { collectProductTypes, parseProductTypes, subcategoryId, subcategoryTitle } from "../dist/whatsapp/flowCatalog.js";
import { flowProductImageBase64, imageMime, listingLocation, shopLocationLabel } from "../dist/whatsapp/flowEndpoint.js";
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
    search: async (query) => query.trim()
      ? [{ id: "16", title: "Nike Black Sneakers - NGN 15,000", description: "Black sneakers" }]
      : [],
    categoryProducts: async (categoryId, subcategoryId) => (
      categoryId === "16" && subcategoryId === "sneakers"
        ? [{ id: "16", title: "Nike Black Sneakers - NGN 15,000", description: "Sneakers" }]
        : []
    ),
    product: async (id) => id === "16"
      ? {
          product_id: "16",
          product_name: "Nike Black Sneakers",
          product_price: "NGN 15,000",
          product_description: "Black sneakers",
          vendor_name: "Ada Shoes",
          vendor_location: "Awka, Anambra",
          product_image_base64: "aW1hZ2U=",
        }
      : null,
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
  assert.equal(missing.screen, "PRODUCT_RESULTS");
  assert.match(missing.data.results_message, /not available/);
  const empty = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { category_id: "9" },
  }, catalog());
  assert.equal(empty.screen, "PRODUCT_RESULTS");
  assert.match(empty.data.results_message, /no product types/);
});

test("invalid flow token and invalid subcategory are rejected", async () => {
  const token = await handleFlowDataExchange({ action: "INIT", flow_token: "" }, catalog());
  assert.match(token.data.error_message, /not valid/);
  const bad = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { category_id: "16", subcategory_id: "not-a-type" },
  }, catalog());
  assert.equal(bad.screen, "PRODUCT_RESULTS");
  assert.match(bad.data.results_message, /not available/);
  assert.equal(subcategoryTitle(parseProductTypes(footwear), "sneakers"), "Sneakers");
});

test("a shopping-method request does not choose the search screen", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "SELECT_SHOPPING_METHOD", shopping_option: "SEARCH" },
  }, catalog());
  assert.notEqual(response.screen, "SEARCH_PRODUCTS");
  assert.notEqual(response.screen, "CATEGORY_SELECTION");
});

test("AI search ignores a missing shopping option", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    screen: "SEARCH_PRODUCTS",
    flow_token: "shop-1",
    data: { search_query: "black Nike sneakers" },
  }, catalog());
  assert.equal(response.screen, "PRODUCT_RESULTS");
  assert.equal(response.data.products[0].id, "16");
  assert.match(response.data.results_message, /found these products/);
});

test("AI search returns product results", async () => {
  const found = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "AI_PRODUCT_SEARCH", search_query: "black Nike sneakers" },
  }, catalog());
  assert.equal(found.screen, "PRODUCT_RESULTS");
  assert.equal(found.data.products[0].id, "16");
  const empty = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "AI_PRODUCT_SEARCH", search_query: "   " },
  }, catalog());
  assert.equal(empty.data.products[0].id, "0");
});

test("subcategory selection returns product results", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "CATEGORY_PRODUCT_SEARCH", category_id: "16", subcategory_id: "sneakers" },
  }, catalog());
  assert.equal(response.screen, "PRODUCT_RESULTS");
  assert.equal(response.data.products[0].id, "16");
  const missing = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "CATEGORY_PRODUCT_SEARCH", category_id: "16", subcategory_id: "not-a-type" },
  }, catalog());
  assert.match(missing.data.results_message, /not available/);
});

test("viewing a product returns details and does not complete the flow", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_PRODUCT_DETAILS", product_id: "16" },
  }, catalog());
  assert.equal(response.screen, "PRODUCT_DETAILS");
  assert.equal(response.data.product_id, "16");
  assert.equal(response.data.vendor_name, "Ada Shoes");
  assert.equal(response.data.vendor_location, "Awka, Anambra");
  const gone = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_PRODUCT_DETAILS", product_id: "404" },
  }, catalog());
  assert.equal(gone.screen, "PRODUCT_RESULTS");
});

test("INIT still loads the category list", async () => {
  const response = await handleFlowDataExchange({
    action: "INIT",
    flow_token: "shop-1",
  }, catalog());
  assert.equal(response.screen, "CATEGORY_SELECTION");
  assert.equal(response.data.categories.length, 2);
});

test("an unknown shopping option stays on welcome", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "SELECT_SHOPPING_METHOD", shopping_option: "CATEGORY" },
  }, catalog());
  assert.notEqual(response.screen, "WELCOME");
  assert.equal(response.screen, "PRODUCT_RESULTS");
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

test("product images are raw jpeg or png base64 and private URLs are refused", async () => {
  assert.equal(imageMime(Buffer.from([0xff, 0xd8, 0xff, 0x00])), "image/jpeg");
  assert.equal(imageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])), "image/png");
  assert.equal(imageMime(Buffer.from("not-an-image")), null);
  const missing = await flowProductImageBase64(null);
  const local = await flowProductImageBase64("https://127.0.0.1/thumb.jpg");
  const insecure = await flowProductImageBase64("http://cdn.example/thumb.jpg");
  assert.equal(missing.startsWith("data:"), false);
  assert.equal(missing.startsWith("http"), false);
  assert.equal(Buffer.from(missing, "base64").subarray(0, 4).toString("hex"), "89504e47");
  assert.equal(local, missing);
  assert.equal(insecure, missing);
});

test("product result rows show shop location only", () => {
  assert.equal(listingLocation("Awka South, Anambra"), "Shop location: Awka South, Anambra");
  assert.equal(listingLocation("Location unavailable"), "Shop location unavailable");
  assert.equal(listingLocation(""), "Shop location unavailable");
});

test("shop location comes from the shop record", () => {
  assert.equal(shopLocationLabel({ city: "Awka", state: "Anambra" }), "Awka, Anambra");
  assert.equal(shopLocationLabel('{"city":"Ikeja","state":"Lagos"}'), "Ikeja, Lagos");
  assert.equal(shopLocationLabel({ address: "12 Market Road" }), "12 Market Road");
  assert.equal(shopLocationLabel(null), "Location unavailable");
  assert.equal(shopLocationLabel({}), "Location unavailable");
});

test("collectProductTypes walks nested arrays", () => {
  const titles = [...collectProductTypes({ beauty: { "skin care": ["serum", "serum"] } }).values()];
  assert.deepEqual(titles.sort(), ["Beauty", "Serum", "Skin Care"]);
});
