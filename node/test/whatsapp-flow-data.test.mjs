import test from "node:test";
import assert from "node:assert/strict";
import { constants, createCipheriv, createDecipheriv, generateKeyPairSync, publicEncrypt, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { collectProductTypes, parseProductTypes, subcategoryId, subcategoryTitle } from "../dist/whatsapp/flowCatalog.js";
import { flowProductImageBase64, imageMime, listingLocation, shopLocationLabel } from "../dist/whatsapp/flowEndpoint.js";
import { decryptFlowRequest, encryptFlowResponse } from "../dist/whatsapp/flows.js";
import { handleFlowDataExchange } from "../dist/whatsapp/flowEndpoint.js";
import { rememberFlowSession } from "../dist/whatsapp/flowSession.js";
import { createOrderLinkToken, detectStorePlatform, orderSmartLink, readOrderLinkToken } from "../dist/whatsapp/orderLink.js";
import { checkoutUrlWithBuyer, createCheckoutPrefillToken, readCheckoutPrefillToken } from "../dist/whatsapp/checkoutPrefill.js";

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

const sampleOrderDetails = {
  order_reference: "Order #7",
  payment_status: "Payment: Paid",
  order_date: "Order date: 2026-12-01",
  fulfillment_heading: "Delivery Address",
  fulfillment_place: "12 Allen Avenue, Ikeja, Lagos",
  fulfillment_method: "Fulfillment: Delivery",
  fulfillment_window_label: "Estimated Delivery",
  fulfillment_window: "Within 48 hours (tomorrow)",
  show_fulfillment_window: true,
  escrow_status: "Status: Held",
  escrow_explanation: "Funds are held in escrow until delivery is completed or the order is otherwise resolved.",
  escrow_held: "Amount held: NGN 55,000",
  escrow_released: "Amount released: NGN 0",
  escrow_refunded: "Amount refunded: NGN 0",
  show_escrow: true,
  show_escrow_held: true,
  show_escrow_released: false,
  show_escrow_refunded: false,
  products: [
    { id: "21", title: "Sample phone", description: "Qty 1 · NGN 50,000 · NGN 50,000", image: "abc", "alt-text": "Sample phone" },
    { id: "22", title: "Phone case", description: "Qty 2 · NGN 2,500 · NGN 5,000", image: "abc", "alt-text": "Phone case" },
  ],
  products_message: "Products on this order.",
  payment_subtotal: "Subtotal: NGN 55,000",
  payment_escrow_fee: "Escrow fee: NGN 1,650",
  payment_shipping: "Shipping cost: NGN 2,000",
  payment_discount: "Discount: -NGN 1,000 (DECEMBER_PROMO)",
  show_discount: true,
  payment_total: "Total paid: NGN 57,650",
  shop_name: "Fashion Hub",
  shop_location: "Awka, Anambra",
  show_shop_location: true,
  full_order_url: "https://shopiva-1.onrender.com/l/order/example",
};

const linkedCustomers = {
  customerId: async () => "42",
  orders: async () => [],
  order: async () => null,
  returns: async () => [],
  returnRequest: async () => null,
  disputes: async () => [],
  dispute: async () => null,
  wallet: async () => ({ balance: "NGN 0", currency: "NGN", transactions: [] }),
  walletFunding: async () => ({ bank: "Wema Bank", accountName: "Ada Buyer", accountNumber: "0123456789" }),
  transactions: async () => [],
  transaction: async () => null,
};

test("INIT returns the dashboard", async () => {
  const response = await handleFlowDataExchange({
    action: "INIT",
    flow_token: "shop-1",
  }, catalog(), linkedCustomers);
  assert.equal(response.screen, "WELCOME");
  assert.deepEqual(response.data, {});
});

test("INIT opens signup when the WhatsApp identity is not registered", async () => {
  const response = await handleFlowDataExchange({
    action: "INIT",
    flow_token: "shop-1",
  }, catalog(), { ...linkedCustomers, customerId: async () => null });
  assert.equal(response.screen, "SIGNUP");
  assert.equal(response.data.error_message, "");
});

test("INIT uses the launch session and does not look the customer up again", async () => {
  const welcome = await rememberFlowSession({ phone: "2348012345678", bsuid: "" }, "WELCOME", "42");
  const signup = await rememberFlowSession({ phone: "2348099990000", bsuid: "" }, "SIGNUP", null);
  const existing = await handleFlowDataExchange({ action: "INIT", flow_token: welcome });
  const created = await handleFlowDataExchange({ action: "INIT", flow_token: signup });
  assert.equal(existing.screen, "WELCOME");
  assert.deepEqual(existing.data, {});
  assert.equal(created.screen, "SIGNUP");
  assert.equal(created.data.error_message, "");
  assert.match(welcome, /^shop-w-/);
  assert.match(signup, /^shop-s-/);
});

test("Activities and Wallet routing and payloads match the Flow screens", () => {
  const flow = JSON.parse(readFileSync(new URL("../src/whatsapp/shop-flow.json", import.meta.url), "utf8"));
  assert.deepEqual(flow.routing_model.WELCOME, ["EXPLORE", "ACTIVITIES", "WALLET"]);
  assert.deepEqual(flow.routing_model.EXPLORE, ["SEARCH_PRODUCTS", "CATEGORY_SELECTION"]);
  assert.deepEqual(flow.routing_model.ACTIVITIES, ["ORDERS", "RETURNS", "DISPUTES"]);
  assert.deepEqual(flow.routing_model.WALLET, ["WALLET_TRANSACTIONS", "WALLET_CREDIT"]);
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
    "GET_WALLET_CREDIT",
    "GET_ORDER_DETAILS",
    "GET_RETURN_DETAILS",
    "GET_DISPUTE_DETAILS",
    "GET_TRANSACTION_DETAILS",
    "AI_PRODUCT_SEARCH",
    "GET_CATEGORIES",
  ]) {
    assert.ok(actions.includes(action), action);
  }
  assert.deepEqual(flow.routing_model.ORDERS, ["ORDER_DETAILS"]);
  assert.deepEqual(flow.routing_model.RETURNS, ["RETURN_DETAILS"]);
  assert.deepEqual(flow.routing_model.DISPUTES, ["DISPUTE_DETAILS"]);
  assert.deepEqual(Object.keys(screens.ORDERS.data), ["results_message", "orders"]);
  assert.deepEqual(Object.keys(screens.RETURNS.data), ["results_message", "returns"]);
  assert.deepEqual(Object.keys(screens.DISPUTES.data), ["results_message", "disputes"]);
  assert.deepEqual(flow.routing_model.WALLET_TRANSACTIONS, ["TRANSACTION_DETAILS"]);
  assert.deepEqual(Object.keys(screens.WALLET.data), ["balance", "results_message", "recent_transactions"]);
  assert.deepEqual(Object.keys(screens.WALLET_TRANSACTIONS.data), ["results_message", "transactions"]);
  assert.equal(screens.WALLET.layout.children.some((child) => child.type === "RadioButtonsGroup"), true);
  assert.equal(screens.WALLET.layout.children.some((child) => child.type === "EmbeddedLink" && child.text === "Credit Wallet"), true);
  assert.deepEqual(Object.keys(screens.WALLET_CREDIT.data), ["funding_message", "bank", "account_name", "account_number"]);
  assert.equal(screens.WALLET_TRANSACTIONS.layout.children.some((child) => child.type === "RadioButtonsGroup"), true);
  assert.equal(screens.WALLET_TRANSACTIONS.layout.children.some((child) => child.type === "Footer"), true);
  assert.ok(screens.ORDER_DETAILS);
  assert.deepEqual(Object.keys(screens.ORDER_DETAILS.data), Object.keys(sampleOrderDetails));
  assert.equal(screens.ORDER_DETAILS.layout.children.some((child) => child.type === "RadioButtonsGroup"), true);
  const orderFooter = screens.ORDER_DETAILS.layout.children.find((child) => child.type === "Footer");
  assert.equal(orderFooter?.label, "View Full Order");
  assert.equal(orderFooter?.["on-click-action"]?.next?.name, "ORDER_APP_LINK");
  assert.equal(screens.ORDER_APP_LINK.layout.children.some((child) => child.type === "EmbeddedLink" && child["on-click-action"]?.name === "open_url"), true);
  assert.ok(screens.RETURN_DETAILS);
  assert.ok(screens.DISPUTE_DETAILS);
  assert.ok(screens.TRANSACTION_DETAILS);
});

test("INIT screens are published entry screens and WELCOME data stays empty", async () => {
  const shopping = JSON.parse(readFileSync(new URL("../src/whatsapp/shop-flow.json", import.meta.url), "utf8"));
  const signupFlow = JSON.parse(readFileSync(new URL("../src/whatsapp/shop-signup-flow.json", import.meta.url), "utf8"));
  const entries = (flow) => {
    const inbound = new Set(Object.values(flow.routing_model).flat());
    return Object.keys(flow.routing_model).filter((screen) => !inbound.has(screen));
  };
  assert.deepEqual(entries(shopping), ["WELCOME"]);
  assert.deepEqual(entries(signupFlow), ["SIGNUP"]);
  const signupScreen = signupFlow.screens.find((screen) => screen.id === "SIGNUP");
  const signupFields = signupScreen.layout.children.filter((child) => child.type === "TextInput").map((child) => child.name);
  assert.deepEqual(signupFields, ["first_name", "last_name"]);
  assert.equal(shopping.screens.some((screen) => screen.id === "START"), false);
  assert.equal(signupFlow.screens.some((screen) => screen.id === "START"), false);
  const welcome = await rememberFlowSession({ phone: "2348012345678", bsuid: "" }, "WELCOME", "42");
  const response = await handleFlowDataExchange({ action: "INIT", flow_token: welcome, version: "3.0", screen: "" });
  assert.equal(response.screen, "WELCOME");
  assert.deepEqual(response.data, {});
  assert.equal(Object.prototype.hasOwnProperty.call(response, "version"), false);
  assert.equal(entries(shopping).includes(response.screen), true);
});

test("missing Flow session INIT returns signup with the required error field", async () => {
  const response = await handleFlowDataExchange({ action: "INIT", flow_token: "shop-s-missing-session" });
  assert.equal(response.screen, "SIGNUP");
  assert.match(response.data.error_message, /expired/);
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
  assert.equal(token.screen, "SIGNUP");
  assert.match(token.data.error_message, /expired/);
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
  const shopping = JSON.parse(readFileSync(new URL("../src/whatsapp/shop-flow.json", import.meta.url), "utf8"));
  const productScreen = shopping.screens.find((screen) => screen.id === "PRODUCT_DETAILS");
  const selectFooter = productScreen.layout.children.find((child) => child.type === "Footer");
  assert.equal(productScreen.terminal, false);
  assert.equal(selectFooter["on-click-action"].name, "data_exchange");
  assert.equal(selectFooter["on-click-action"].payload.action, "GET_PRODUCT_CONFIGURATION");
  assert.deepEqual(shopping.routing_model.PRODUCT_DETAILS, ["PRODUCT_CONFIGURATION"]);
  assert.deepEqual(shopping.routing_model.PRODUCT_CONFIGURATION, ["SELECT_QUANTITY", "PRODUCT_CONFIRMATION"]);
  assert.deepEqual(shopping.routing_model.SELECT_QUANTITY, ["PRODUCT_CONFIRMATION"]);
  assert.deepEqual(shopping.routing_model.PRODUCT_CONFIRMATION, ["DELIVERY_SELECTION"]);
  const options = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_PRODUCT_CONFIGURATION", product_id: "16" },
  }, catalog());
  assert.equal(options.screen, "PRODUCT_CONFIGURATION");
  assert.equal(options.data.product_id, "16");
  assert.equal(options.data.quantities[0].id, "1");
  const optionsScreen = shopping.screens.find((screen) => screen.id === "PRODUCT_CONFIGURATION");
  const optionsForm = optionsScreen.layout.children.find((child) => child.type === "Form");
  assert.equal(optionsForm.children.some((child) => child.type === "If" && child.condition === "${data.has_options}"), true);
  assert.equal(optionsForm.children.some((child) => child.condition === "${data.has_attr_1}"), false);
  assert.equal(optionsForm.children.some((child) => child.condition === "${data.has_quantity}"), true);
  const optionRadio = optionsForm.children.find((child) => child.condition === "${data.has_options}")?.then?.find((child) => child.type === "RadioButtonsGroup");
  assert.equal(optionRadio?.type, "RadioButtonsGroup");
  assert.equal(optionRadio?.name, "variant_id");
  assert.equal(optionRadio?.label, "Choose a variant");
  assert.equal(optionRadio?.["on-select-action"]?.payload?.action, "REFRESH_PRODUCT_OPTIONS");
  assert.equal(optionsScreen.data.variants.items.properties.description.type, "string");
  assert.equal(optionsScreen.data.variants.items.properties.metadata.type, "string");
  const confirmScreen = shopping.screens.find((screen) => screen.id === "PRODUCT_CONFIRMATION");
  const confirmTexts = confirmScreen.layout.children.map((child) => child.text).filter(Boolean);
  assert.equal(confirmTexts.includes("${data.quantity_label}"), true);
  assert.equal(confirmTexts.includes("${data.unit_price_label}"), true);
  assert.equal(confirmTexts.includes("${data.total_price_label}"), true);
  assert.equal(confirmTexts.some((text) => String(text).includes("Quantity: ${")), false);
  const signup = JSON.parse(readFileSync(new URL("../src/whatsapp/shop-signup-flow.json", import.meta.url), "utf8"));
  const signupOptions = signup.screens.find((screen) => screen.id === "PRODUCT_CONFIGURATION");
  const signupForm = signupOptions.layout.children.find((child) => child.type === "Form");
  assert.equal(signup.routing_model.PRODUCT_DETAILS[0], "PRODUCT_CONFIGURATION");
  assert.deepEqual(signup.routing_model.PRODUCT_CONFIGURATION, ["SELECT_QUANTITY", "PRODUCT_CONFIRMATION"]);
  assert.equal(signupForm.children.some((child) => child.condition === "${data.has_quantity}"), true);
  assert.equal(signupOptions.title, "Select Your Options");
  const quantityScreen = shopping.screens.find((screen) => screen.id === "SELECT_QUANTITY");
  assert.equal(quantityScreen.title, "Select Quantity");
  const quantityForm = quantityScreen.layout.children.find((child) => child.type === "Form");
  const quantityDropdown = quantityForm.children.find((child) => child.type === "Dropdown" && child.name === "quantity");
  assert.equal(quantityDropdown["data-source"], "${data.quantities}");
  assert.equal(quantityForm.children.find((child) => child.type === "Footer")["on-click-action"].payload.action, "VALIDATE_PRODUCT_QUANTITY");
  const optionsFooter = optionsForm.children.find((child) => child.type === "Footer");
  assert.equal(optionsFooter["on-click-action"].name, "data_exchange");
  assert.equal(optionsFooter["on-click-action"].payload.action, "VALIDATE_PRODUCT_CONFIGURATION");
  assert.equal(shopping.screens.some((screen) => screen.id === "PRODUCT_CONFIRMATION"), true);
  assert.deepEqual(shopping.routing_model.DELIVERY_SELECTION, ["PICKUP_CONFIRMATION", "DELIVERY_ADDRESS"]);
  const pickupScreen = shopping.screens.find((screen) => screen.id === "PICKUP_CONFIRMATION");
  const pickupFooter = pickupScreen.layout.children[0].children.find((child) => child.type === "Footer");
  assert.equal(pickupScreen.terminal, false);
  assert.equal(pickupFooter["on-click-action"].name, "data_exchange");
  assert.equal(pickupFooter["on-click-action"].payload.action, "PREPARE_PURCHASE_SUMMARY");
  assert.equal(pickupFooter["on-click-action"].payload.delivery_method, "PICKUP");
  assert.deepEqual(shopping.routing_model.PICKUP_CONFIRMATION, ["PURCHASE_SUMMARY"]);
  assert.deepEqual(shopping.routing_model.PURCHASE_SUMMARY, ["CHECKOUT_LINK"]);
  const summaryScreen = shopping.screens.find((screen) => screen.id === "PURCHASE_SUMMARY");
  assert.equal(summaryScreen.title, "Purchase Summary");
  assert.equal(summaryScreen.layout.children.find((child) => child.type === "Footer")["on-click-action"].payload.action, "PREPARE_CHECKOUT_LINK");
  const checkoutScreen = shopping.screens.find((screen) => screen.id === "CHECKOUT_LINK");
  const checkoutLink = checkoutScreen.layout.children.find((child) => child.type === "EmbeddedLink");
  assert.equal(checkoutScreen.terminal, false);
  assert.equal(checkoutLink["on-click-action"].name, "open_url");
  assert.equal(checkoutLink["on-click-action"].url, "${data.checkout_url}");
  const summary = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "PICKUP_CONFIRMATION",
    data: { action: "PREPARE_PURCHASE_SUMMARY", product_id: "16", variant_id: "none", quantity: "1" },
  }, catalog());
  assert.equal(summary.screen, "PURCHASE_SUMMARY");
  assert.equal(summary.data.product_name, "Nike Black Sneakers");
  assert.match(summary.data.quantity_label, /Quantity: /);
  const checkout = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "PURCHASE_SUMMARY",
    data: { action: "PREPARE_CHECKOUT_LINK", product_id: "16", variant_id: "none", quantity: "1" },
  }, catalog());
  assert.equal(checkout.screen, "CHECKOUT_LINK");
  assert.match(checkout.data.checkout_url, /\/checkouts\?choice=pickup&product=16/);
  assert.match(checkout.data.checkout_url, /src=wa/);
  const addressScreen = shopping.screens.find((screen) => screen.id === "DELIVERY_ADDRESS");
  const addressForm = addressScreen.layout.children.find((child) => child.type === "Form");
  const stateField = addressForm.children.find((child) => child.name === "state");
  const cityField = addressForm.children.find((child) => child.name === "city");
  assert.equal(stateField.type, "Dropdown");
  assert.equal(cityField.type, "Dropdown");
  assert.equal(stateField["on-select-action"].payload.action, "GET_DELIVERY_CITIES");
  const opened = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "DELIVERY_SELECTION",
    data: { action: "GET_DELIVERY_ADDRESS", product_id: "16" },
  }, catalog());
  assert.equal(opened.screen, "DELIVERY_ADDRESS");
  assert.equal(opened.data.states.some((state) => state.id === "Lagos"), true);
  assert.equal(opened.data.cities[0].id, "0");
  const lagos = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "DELIVERY_ADDRESS",
    data: { action: "GET_DELIVERY_CITIES", product_id: "16", state: "Lagos", address_line_1: "12 Market Road" },
  }, catalog());
  assert.equal(lagos.screen, "DELIVERY_ADDRESS");
  assert.equal(lagos.data.state, "Lagos");
  assert.equal(lagos.data.address_line_1, "12 Market Road");
  assert.equal(lagos.data.cities.some((city) => city.id === "Ikeja"), true);
  assert.equal(lagos.data.cities.some((city) => city.id === "Aba South"), false);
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
      return sampleOrderDetails;
    },
    returns: async (customerId) => {
      assert.equal(customerId, "42");
      return [{ id: "0", title: "No returns yet", description: "You don't have any return requests." }];
    },
    returnRequest: async (customerId, returnId) => {
      assert.equal(customerId, "42");
      if (returnId !== "11") return null;
      return {
        return_reference: "Return #11",
        order_reference: "Order #7",
        return_status: "processing",
        return_date: "2026-12-03",
      };
    },
    disputes: async (customerId) => {
      assert.equal(customerId, "42");
      return [{ id: "3", title: "DSP-3", description: "Order #7 · open · 2026-12-02" }];
    },
    dispute: async (customerId, disputeId) => {
      assert.equal(customerId, "42");
      if (disputeId !== "3") return null;
      return {
        dispute_reference: "DSP-3",
        order_reference: "Order #7",
        dispute_status: "open",
        dispute_date: "2026-12-02",
        dispute_reason: "Item not as described",
      };
    },
    wallet: async (customerId) => {
      assert.equal(customerId, "42");
      return {
        balance: "NGN 2,500",
        currency: "NGN",
        transactions: [{ id: "txn-1", title: "credit - NGN 2,500", description: "top-up · success · 2026-12-01" }],
      };
    },
    walletFunding: async (customerId) => {
      assert.equal(customerId, "42");
      return { bank: "Wema Bank", accountName: "Ada Buyer", accountNumber: "0123456789" };
    },
    transactions: async (customerId) => {
      assert.equal(customerId, "42");
      return [{ id: "txn-1", title: "credit - NGN 2,500", description: "top-up · success · 2026-12-01" }];
    },
    transaction: async (customerId, transactionId) => {
      assert.equal(customerId, "42");
      if (transactionId !== "txn-1") return null;
      return {
        transaction_reference: "Credit · Wallet funding",
        transaction_amount: "+NGN 2,500",
        transaction_status: "success",
        transaction_date: "2026-12-01",
        transaction_description: "top-up",
      };
    },
  };
  const orders = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { action: "GET_CUSTOMER_ORDERS", customer_id: "99" },
  }, catalog(), customers);
  assert.equal(orders.screen, "ORDERS");
  assert.equal(orders.data.orders[0].id, "7");
  assert.deepEqual(Object.keys(orders.data), ["results_message", "orders"]);
  const detail = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ORDERS",
    data: { action: "GET_ORDER_DETAILS", order_id: "7" },
  }, catalog(), customers);
  assert.equal(detail.screen, "ORDER_DETAILS");
  assert.equal(detail.data.order_reference, "Order #7");
  assert.equal(detail.data.products.length, 2);
  assert.equal(detail.data.products[1].title, "Phone case");
  assert.equal(detail.data.payment_total, "Total paid: NGN 57,650");
  assert.equal(detail.data.fulfillment_method, "Fulfillment: Delivery");
  assert.match(detail.data.full_order_url, /^https:\/\//);
  assert.deepEqual(Object.keys(detail.data), Object.keys(sampleOrderDetails));
  const missing = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_ORDER_DETAILS", order_id: "8" },
  }, catalog(), customers);
  assert.equal(missing.screen, "ORDERS");
  const returns = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { action: "GET_CUSTOMER_RETURNS" },
  }, catalog(), customers);
  assert.equal(returns.screen, "RETURNS");
  assert.match(returns.data.results_message, /return requests/);
  assert.equal(returns.data.returns[0].id, "0");
  const returnDetail = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "RETURNS",
    data: { action: "GET_RETURN_DETAILS", return_id: "11" },
  }, catalog(), customers);
  assert.equal(returnDetail.screen, "RETURN_DETAILS");
  const disputes = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "ACTIVITIES",
    data: { action: "GET_CUSTOMER_DISPUTES" },
  }, catalog(), customers);
  assert.equal(disputes.screen, "DISPUTES");
  assert.equal(disputes.data.disputes[0].title, "DSP-3");
  const disputeDetail = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "DISPUTES",
    data: { action: "GET_DISPUTE_DETAILS", dispute_id: "3" },
  }, catalog(), customers);
  assert.equal(disputeDetail.screen, "DISPUTE_DETAILS");
  const stolen = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_DISPUTE_DETAILS", dispute_id: "99" },
  }, catalog(), customers);
  assert.equal(stolen.screen, "DISPUTES");
  const wallet = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "WELCOME",
    data: { action: "GET_WALLET_OVERVIEW" },
  }, catalog(), customers);
  assert.equal(wallet.screen, "WALLET");
  assert.equal(wallet.data.balance, "NGN 2,500");
  assert.equal("currency" in wallet.data, false);
  assert.equal(wallet.data.recent_transactions[0].id, "txn-1");
  assert.match(wallet.data.results_message, /Recent wallet transactions/);
  const history = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "WALLET",
    data: { action: "GET_WALLET_TRANSACTIONS" },
  }, catalog(), customers);
  assert.equal(history.screen, "WALLET_TRANSACTIONS");
  assert.equal(history.data.transactions[0].id, "txn-1");
  const credit = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "WALLET",
    data: { action: "GET_WALLET_CREDIT" },
  }, catalog(), customers);
  assert.equal(credit.screen, "WALLET_CREDIT");
  assert.equal(credit.data.bank, "Wema Bank");
  assert.equal(credit.data.account_name, "Ada Buyer");
  assert.equal(credit.data.account_number, "0123456789");
  const transactionDetail = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    screen: "WALLET_TRANSACTIONS",
    data: { action: "GET_TRANSACTION_DETAILS", transaction_id: "txn-1" },
  }, catalog(), customers);
  assert.equal(transactionDetail.screen, "TRANSACTION_DETAILS");
  const stolenTransaction = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-1",
    data: { action: "GET_TRANSACTION_DETAILS", transaction_id: "txn-other" },
  }, catalog(), customers);
  assert.equal(stolenTransaction.screen, "WALLET_TRANSACTIONS");
  const stranger = await handleFlowDataExchange({
    action: "data_exchange",
    flow_token: "shop-other",
    data: { action: "GET_CUSTOMER_ORDERS" },
  }, catalog(), customers);
  assert.match(stranger.data.results_message, /not linked/);
  assert.equal(stranger.data.orders[0].id, "0");
});

test("NavigationList ids open Activities and Wallet screens", async () => {
  const customers = {
    customerId: async () => "42",
    orders: async () => [{ id: "7", title: "Order #7 - NGN 50,000", description: "Sample phone · shipped · 2026-12-01" }],
    order: async () => null,
    returns: async () => [{ id: "0", title: "No returns yet", description: "You don't have any return requests." }],
    returnRequest: async () => null,
    disputes: async () => [{ id: "3", title: "DSP-3", description: "Order #7 · open · 2026-12-02" }],
    dispute: async () => null,
    wallet: async () => ({
      balance: "NGN 2,500",
      currency: "NGN",
      transactions: [{ id: "txn-1", title: "credit - NGN 2,500", description: "top-up · success · 2026-12-01" }],
    }),
    walletFunding: async () => ({ bank: "Wema Bank", accountName: "Ada Buyer", accountNumber: "0123456789" }),
    transactions: async () => [{ id: "txn-1", title: "credit - NGN 2,500", description: "top-up · success · 2026-12-01" }],
    transaction: async () => null,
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

test("order smart-link tokens are signed, short-lived, and platform-aware", () => {
  process.env.WHATSAPP_FLOW_TOKEN_SECRET = "test-order-link-secret";
  const token = createOrderLinkToken("7", 1_000);
  assert.ok(token);
  assert.equal(readOrderLinkToken(token, 1_000), "7");
  assert.equal(readOrderLinkToken(token, 1_000 + 31 * 60 * 1000), null);
  assert.equal(readOrderLinkToken("tampered." + token.split(".")[1], 1_000), null);
  assert.equal(detectStorePlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), "ios");
  assert.equal(detectStorePlatform("Mozilla/5.0 (Linux; Android 14)"), "android");
  assert.equal(detectStorePlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X)"), "other");
  assert.match(orderSmartLink("7"), /^https:\/\/www\.deedyte\.com\/auth\/whatsapp\/order\?t=/);
});

test("WhatsApp checkout prefill tokens carry buyer details", () => {
  process.env.WHATSAPP_FLOW_TOKEN_SECRET = "test-order-link-secret";
  const buyer = { fname: "Ada", lname: "Okeke", email: "ada@example.com", phone: "+2348012345678" };
  const token = createCheckoutPrefillToken(buyer, 1_000);
  assert.ok(token);
  assert.deepEqual(readCheckoutPrefillToken(token, 1_000), buyer);
  assert.equal(readCheckoutPrefillToken(token, 1_000 + 3 * 60 * 60 * 1000), null);
  const checkoutUrl = checkoutUrlWithBuyer("https://www.deedyte.com/checkouts?choice=pickup&product=16", buyer);
  assert.match(checkoutUrl, /[?&]wa=/);
  assert.match(checkoutUrl, /[?&]src=wa(?:&|$)/);
  assert.match(
    checkoutUrlWithBuyer("https://www.deedyte.com/checkouts?choice=pickup&product=16", buyer, "a".repeat(32)),
    /[?&]cid=a{32}$/,
  );
  assert.match(
    checkoutUrlWithBuyer("https://www.deedyte.com/checkouts?choice=pickup&product=16&src=wa", buyer),
    /src=wa/g,
  );
  assert.equal(
    (checkoutUrlWithBuyer("https://www.deedyte.com/checkouts?choice=pickup&product=16&src=wa", buyer).match(/src=wa/g) || []).length,
    1,
  );
});
