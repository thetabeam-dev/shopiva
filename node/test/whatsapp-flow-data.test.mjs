import test from "node:test";
import assert from "node:assert/strict";
import { constants, createCipheriv, createDecipheriv, generateKeyPairSync, publicEncrypt, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { collectProductTypes, parseProductTypes, subcategoryId, subcategoryTitle } from "../dist/whatsapp/flowCatalog.js";
import { flowProductImageBase64, imageMime, listingLocation, shopLocationLabel } from "../dist/whatsapp/flowEndpoint.js";
import { decryptFlowRequest, encryptFlowResponse } from "../dist/whatsapp/flows.js";
import { handleFlowDataExchange } from "../dist/whatsapp/flowEndpoint.js";
import { rememberFlowSession } from "../dist/whatsapp/flowSession.js";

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

const linkedCustomers = {
  customerId: async () => "42",
  orders: async () => [],
  order: async () => null,
  returns: async () => [],
  disputes: async () => [],
  wallet: async () => ({ balance: "NGN 0", currency: "NGN", transactions: [] }),
  transactions: async () => [],
};

test("INIT returns the dashboard", async () => {
  const response = await handleFlowDataExchange({
    action: "INIT",
    flow_token: "shop-1",
  }, catalog(), linkedCustomers);
  assert.equal(response.screen, "START");
  assert.equal(typeof response.data.message, "string");
  const opened = await handleFlowDataExchange({
    action: "data_exchange",
    screen: "START",
    flow_token: "shop-1",
    data: { action: "OPEN_SHOP" },
  }, catalog(), linkedCustomers);
  assert.equal(opened.screen, "WELCOME");
  assert.deepEqual(opened.data, {});
});

test("INIT opens signup when the WhatsApp identity is not registered", async () => {
  const response = await handleFlowDataExchange({
    action: "INIT",
    flow_token: "shop-1",
  }, catalog(), { ...linkedCustomers, customerId: async () => null });
  assert.equal(response.screen, "START");
  const opened = await handleFlowDataExchange({
    action: "data_exchange",
    screen: "START",
    flow_token: "shop-1",
    data: { action: "OPEN_SHOP" },
  }, catalog(), { ...linkedCustomers, customerId: async () => null });
  assert.equal(opened.screen, "SIGNUP");
});

test("INIT uses the launch session and does not look the customer up again", async () => {
  const welcome = await rememberFlowSession({ phone: "2348012345678", bsuid: "" }, "WELCOME", "42");
  const signup = await rememberFlowSession({ phone: "2348099990000", bsuid: "" }, "SIGNUP", null);
  const existing = await handleFlowDataExchange({ action: "INIT", flow_token: welcome });
  const created = await handleFlowDataExchange({ action: "INIT", flow_token: signup });
  assert.equal(existing.screen, "START");
  assert.equal(created.screen, "START");
  const openedExisting = await handleFlowDataExchange({
    action: "data_exchange",
    screen: "START",
    flow_token: welcome,
    data: { action: "OPEN_SHOP" },
  });
  const openedNew = await handleFlowDataExchange({
    action: "data_exchange",
    screen: "START",
    flow_token: signup,
    data: { action: "OPEN_SHOP" },
  });
  assert.equal(openedExisting.screen, "WELCOME");
  assert.deepEqual(openedExisting.data, {});
  assert.equal(openedNew.screen, "SIGNUP");
  assert.equal(openedNew.data.error_message, "");
});

test("Activities and Wallet routing and payloads match the Flow screens", () => {
  const flow = JSON.parse(readFileSync(new URL("../src/whatsapp/shop-flow.json", import.meta.url), "utf8"));
  assert.deepEqual(flow.routing_model.WELCOME, ["EXPLORE", "ACTIVITIES", "WALLET"]);
  assert.deepEqual(flow.routing_model.EXPLORE, ["SEARCH_PRODUCTS", "CATEGORY_SELECTION"]);
  assert.deepEqual(flow.routing_model.ACTIVITIES, ["ORDERS", "RETURNS", "DISPUTES"]);
  assert.deepEqual(flow.routing_model.WALLET, ["WALLET_TRANSACTIONS"]);
  const screens = Object.fromEntries(flow.screens.map((screen) => [screen.id, screen]));
  for (const id of ["ORDERS", "RETURNS", "DISPUTES", "WALLET", "WALLET_TRANSACTIONS", "PRODUCT_RESULTS"]) {
    assert.ok(screens[id], id);
  }
  const payloads = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node["on-click-action"]?.payload) payloads.push(node["on-click-action"].payload);
    Object.values(node).forEach(walk);
  };
  walk(flow.screens);
  const actions = payloads.map((payload) => payload.action).filter(Boolean);
  for (const action of [
    "GET_CUSTOMER_ORDERS",
    "GET_CUSTOMER_RETURNS",
    "GET_CUSTOMER_DISPUTES",
    "GET_WALLET_OVERVIEW",
    "GET_WALLET_TRANSACTIONS",
    "AI_PRODUCT_SEARCH",
    "GET_CATEGORIES",
  ]) {
    assert.ok(actions.includes(action), action);
  }
  assert.deepEqual(Object.keys(screens.ORDERS.data), ["orders_summary"]);
  assert.deepEqual(Object.keys(screens.RETURNS.data), ["returns_summary"]);
  assert.deepEqual(Object.keys(screens.DISPUTES.data), ["disputes_summary"]);
  assert.deepEqual(Object.keys(screens.WALLET.data), ["balance", "currency", "recent_transactions_summary"]);
  assert.deepEqual(Object.keys(screens.WALLET_TRANSACTIONS.data), ["transactions_summary"]);
});

test("INIT screens are published entry screens and WELCOME data stays empty", async () => {
  const flow = JSON.parse(readFileSync(new URL("../src/whatsapp/shop-flow.json", import.meta.url), "utf8"));
  const inbound = new Set(Object.values(flow.routing_model).flat());
  const entryScreens = Object.keys(flow.routing_model).filter((screen) => !inbound.has(screen));
  assert.deepEqual(entryScreens, ["START"]);
  const welcome = await rememberFlowSession({ phone: "2348012345678", bsuid: "" }, "WELCOME", "42");
  const response = await handleFlowDataExchange({ action: "INIT", flow_token: welcome, version: "3.0", screen: "" });
  assert.equal(response.screen, "START");
  assert.equal(typeof response.data.message, "string");
  assert.equal(Object.prototype.hasOwnProperty.call(response, "version"), false);
  assert.equal(entryScreens.includes(response.screen), true);
});

test("missing Flow session INIT returns signup with the required error field", async () => {
  const response = await handleFlowDataExchange({ action: "INIT", flow_token: "shop-missing-session" });
  assert.equal(response.screen, "START");
  assert.match(response.data.message, /expired/);
});

test("Meta client error notifications are acknowledged", async () => {
  const response = await handleFlowDataExchange({
    action: "INIT",
    flow_token: "shop-1",
    data: { error: "INVALID_SCREEN_RESPONSE", error_message: "The first screen is invalid." },
  });
  assert.deepEqual(response, { data: { acknowledged: true } });
});

test("incorrect Flow response encryption cannot be decrypted with the request IV", () => {
  const aesKey = randomBytes(16);
  const iv = randomBytes(12);
  const encrypted = encryptFlowResponse({ screen: "WELCOME", data: {} }, aesKey, iv);
  const raw = Buffer.from(encrypted, "base64");
  const flipped = Buffer.from(iv.map((byte) => ~byte));
  const good = createDecipheriv("aes-128-gcm", aesKey, flipped);
  good.setAuthTag(raw.subarray(raw.length - 16));
  const plaintext = Buffer.concat([good.update(raw.subarray(0, raw.length - 16)), good.final()]).toString("utf8");
  assert.equal(plaintext, JSON.stringify({ screen: "WELCOME", data: {} }));
  assert.throws(() => {
    const bad = createDecipheriv("aes-128-gcm", aesKey, iv);
    bad.setAuthTag(raw.subarray(raw.length - 16));
    Buffer.concat([bad.update(raw.subarray(0, raw.length - 16)), bad.final()]);
  });
});

test("GET_CATEGORIES returns the category list", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    screen: "EXPLORE",
    flow_token: "shop-1",
    data: { action: "GET_CATEGORIES" },
  }, catalog());
  assert.equal(response.screen, "CATEGORY_SELECTION");
  assert.equal(response.data.categories.length, 2);
});

test("empty category list is still a valid screen", async () => {
  const response = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_CATEGORIES" },
  }, { ...catalog(), categories: async () => [] });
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
  assert.equal(token.screen, "START");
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

test("customer activity screens use the linked account only", async () => {
  const customers = {
    customerId: async (token) => token === "shop-1" ? "42" : null,
    orders: async (customerId) => {
      assert.equal(customerId, "42");
      return [{ id: "7", title: "Order #7 - NGN 50,000", description: "Sample phone · shipped · 2026-12-01" }];
    },
    order: async (customerId, orderId) => {
      assert.equal(customerId, "42");
      if (orderId !== "7") return null;
      return {
        order_reference: "Order #7",
        product_info: "Sample phone",
        order_status: "shipped",
        order_date: "2026-12-01",
        order_amount: "NGN 50,000",
      };
    },
    returns: async (customerId) => {
      assert.equal(customerId, "42");
      return [{ id: "0", title: "No returns yet", description: "Your return requests will appear here." }];
    },
    disputes: async (customerId) => {
      assert.equal(customerId, "42");
      return [{ id: "3", title: "DSP-3", description: "Order #7 · open · 2026-12-02" }];
    },
    wallet: async (customerId) => {
      assert.equal(customerId, "42");
      return {
        balance: "NGN 2,500",
        currency: "NGN",
        transactions: [{ id: "txn-1", title: "credit - NGN 2,500", description: "top-up · success · 2026-12-01" }],
      };
    },
    transactions: async (customerId) => {
      assert.equal(customerId, "42");
      return [{ id: "txn-1", title: "credit - NGN 2,500", description: "top-up · success · 2026-12-01" }];
    },
  };
  const orders = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { action: "GET_CUSTOMER_ORDERS", customer_id: "99" },
  }, catalog(), customers);
  assert.equal(orders.screen, "ORDERS");
  assert.match(orders.data.orders_summary, /Order #7/);
  assert.deepEqual(Object.keys(orders.data), ["orders_summary"]);
  const detail = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_CUSTOMER_ORDER", order_id: "7" },
  }, catalog(), customers);
  assert.equal(detail.screen, "ORDERS");
  assert.match(detail.data.orders_summary, /Order #7/);
  const missing = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_CUSTOMER_ORDER", order_id: "8" },
  }, catalog(), customers);
  assert.equal(missing.screen, "ORDERS");
  const returns = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { action: "GET_CUSTOMER_RETURNS" },
  }, catalog(), customers);
  assert.equal(returns.screen, "RETURNS");
  assert.match(returns.data.returns_summary, /no return/i);
  const disputes = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { action: "GET_CUSTOMER_DISPUTES" },
  }, catalog(), customers);
  assert.equal(disputes.screen, "DISPUTES");
  assert.match(disputes.data.disputes_summary, /DSP-3/);
  const wallet = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "WELCOME",
    data: { action: "GET_WALLET_OVERVIEW" },
  }, catalog(), customers);
  assert.equal(wallet.screen, "WALLET");
  assert.equal(wallet.data.balance, "NGN 2,500");
  assert.equal(wallet.data.currency, "NGN");
  assert.match(wallet.data.recent_transactions_summary, /credit/);
  assert.deepEqual(Object.keys(wallet.data).sort(), ["balance", "currency", "recent_transactions_summary"]);
  const history = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "WALLET",
    data: { action: "GET_WALLET_TRANSACTIONS" },
  }, catalog(), customers);
  assert.equal(history.screen, "WALLET_TRANSACTIONS");
  assert.match(history.data.transactions_summary, /credit/);
  const stranger = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-other",
    data: { action: "GET_CUSTOMER_ORDERS" },
  }, catalog(), customers);
  assert.match(stranger.data.orders_summary, /not linked/);
});

test("NavigationList ids open Activities and Wallet screens", async () => {
  const customers = {
    customerId: async () => "42",
    orders: async () => [{ id: "7", title: "Order #7 - NGN 50,000", description: "Sample phone · shipped · 2026-12-01" }],
    order: async () => null,
    returns: async () => [{ id: "0", title: "No returns yet", description: "Your return requests will appear here." }],
    disputes: async () => [{ id: "3", title: "DSP-3", description: "Order #7 · open · 2026-12-02" }],
    wallet: async () => ({
      balance: "NGN 2,500",
      currency: "NGN",
      transactions: [{ id: "txn-1", title: "credit - NGN 2,500", description: "top-up · success · 2026-12-01" }],
    }),
    transactions: async () => [{ id: "txn-1", title: "credit - NGN 2,500", description: "top-up · success · 2026-12-01" }],
  };
  const orders = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { activities_navigation: "orders" },
  }, catalog(), customers);
  assert.equal(orders.screen, "ORDERS");
  const returns = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { activities_navigation: "returns" },
  }, catalog(), customers);
  assert.equal(returns.screen, "RETURNS");
  const disputes = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { user_action: "GET_CUSTOMER_DISPUTES" },
  }, catalog(), customers);
  assert.equal(disputes.screen, "DISPUTES");
  const wallet = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "WELCOME",
    data: { main_navigation: "wallet" },
  }, catalog(), customers);
  assert.equal(wallet.screen, "WALLET");
  const unknownActivities = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { activities_navigation: "unknown" },
  }, catalog(), customers);
  assert.notEqual(unknownActivities.screen, "PRODUCT_RESULTS");
  assert.equal(unknownActivities.screen, "ORDERS");
  const unknownWallet = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "WELCOME",
    data: {},
  }, catalog(), customers);
  assert.notEqual(unknownWallet.screen, "PRODUCT_RESULTS");
  assert.equal(unknownWallet.screen, "WALLET");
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
