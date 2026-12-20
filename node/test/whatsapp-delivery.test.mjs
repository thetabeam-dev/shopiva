import test from "node:test";
import assert from "node:assert/strict";
import { claimDeliverySession, openDeliverySession, readDeliverySession } from "../dist/whatsapp/delivery.js";
import { deliveryDetailsFlow } from "../dist/whatsapp/replies.js";
import { processWhatsAppWebhook } from "../dist/whatsapp/processor.js";
import { confirmShippingFee } from "../dist/whatsapp/shipping.js";

const product = {
  id: 16,
  name: "Nike Black Sneakers",
  price: 15000,
  currency: "NGN",
  quantity: 2,
  thumbnail_url: "https://cdn.example/shoe.jpg",
  path: "/16",
};

function payload(id, interactive) {
  return { entry: [{ changes: [{ value: { messages: [{ id, from: "2348012345678", type: "interactive", interactive }] } }] }] };
}

test("delivery flow carries the selected product id", () => {
  process.env.META_DELIVERY_FLOW_ID = "999";
  const [message] = deliveryDetailsFlow("16", "2348012345678");
  assert.equal(message.kind, "flow");
  assert.equal(message.flowId, "999");
  assert.equal(message.cta, "Continue");
  assert.equal(message.data.product_id, "16");
  assert.equal(message.data.checkout_session_id, message.token);
  assert.equal(readDeliverySession(message.token, "16")?.productId, "16");
  assert.equal(readDeliverySession(message.token, "99"), null);
});

test("an expired or repeated delivery session is rejected", () => {
  const token = openDeliverySession("16", "2348012345678", 1_000);
  assert.equal(claimDeliverySession(token, "16", 1_000 + 31 * 60 * 1000), null);
  const fresh = openDeliverySession("16", "2348012345678", 5_000);
  assert.equal(claimDeliverySession(fresh, "16", 5_000)?.productId, "16");
  assert.equal(claimDeliverySession(fresh, "16", 5_000), null);
});

test("confirming a product launches the delivery flow", async () => {
  process.env.META_DELIVERY_FLOW_ID = "999";
  const sent = [];
  await processWhatsAppWebhook(payload("select-1", {
    type: "button_reply",
    button_reply: { id: "product:16", title: "Nike Black Sneakers" },
  }), {
    claim: async () => true,
    status: async () => {},
    send: async (_to, message) => { sent.push(message); return "wamid"; },
    search: async () => [],
    product: async (id) => id === "16" ? product : null,
    customer: async () => ({ reason: "missing" }),
    orders: async () => [],
    optOut: async () => {},
    recordSent: async () => {},
    origin: "https://www.deedyte.com",
  });
  assert.equal(sent[0].kind, "image");
  assert.equal(sent[0].link, "https://cdn.example/shoe.jpg");
  assert.equal(sent.at(-1).kind, "flow");
  assert.equal(sent.at(-1).screen, "DELIVERY_SELECTION");
  assert.equal(sent.at(-1).data.product_id, "16");

  sent.length = 0;
  await processWhatsAppWebhook(payload("confirm-1", {
    type: "button_reply",
    button_reply: { id: "confirm:16", title: "Send" },
  }), {
    claim: async () => true,
    status: async () => {},
    send: async (_to, message) => { sent.push(message); return "wamid"; },
    search: async () => [],
    product: async () => product,
    customer: async () => ({ reason: "missing" }),
    orders: async () => [],
    optOut: async () => {},
    recordSent: async () => {},
    origin: "https://www.deedyte.com",
  });
  const launched = sent.find((message) => message.kind === "flow");
  assert.equal(launched.kind, "flow");
  assert.equal(launched.data.product_id, "16");
  assert.equal(launched.data.checkout_session_id, launched.token);
});

test("AI search and category shopping use the same delivery flow", async () => {
  process.env.META_DELIVERY_FLOW_ID = "999";
  const sent = [];
  const base = {
    claim: async () => true,
    status: async () => {},
    send: async (_to, message) => { sent.push(message); return "wamid"; },
    search: async () => [product],
    discover: async () => [product],
    categorySearch: async () => [product],
    product: async () => product,
    customer: async () => ({ reason: "missing" }),
    orders: async () => [],
    optOut: async () => {},
    recordSent: async () => {},
    origin: "https://www.deedyte.com",
  };
  const flow = (id, values) => ({
    entry: [{ changes: [{ value: { messages: [{
      id,
      from: "2348012345678",
      type: "interactive",
      interactive: { type: "nfm_reply", nfm_reply: { response_json: JSON.stringify(values) } },
    }] } }] }],
  });
  await processWhatsAppWebhook(flow("ai", { search_type: "AI_PRODUCT_SEARCH", search_query: "black Nike sneakers" }), base);
  await processWhatsAppWebhook(flow("cat", {
    search_type: "CATEGORY_SEARCH",
    category_id: "16",
    category_name: "Footwear & Accessories",
    subcategory_id: "sneakers",
  }), base);
  assert.equal(sent.filter((message) => message.kind === "list").length, 2);
  sent.length = 0;
  await processWhatsAppWebhook(payload("send", {
    type: "button_reply",
    button_reply: { id: "product:16", title: "Send" },
  }), base);
  const launched = sent.find((message) => message.kind === "flow");
  assert.equal(launched.flowId, "999");
  assert.equal(launched.data.product_id, "16");
  assert.ok(launched.data.checkout_session_id.startsWith("delivery-16-"));
});

const shop = { shopId: "4", vendorId: "9", location: "Ada Shoes, Ikeja, Lagos" };

function deliveryDeps(sent, notified = []) {
  return {
    claim: async () => true,
    status: async () => {},
    send: async (_to, message) => { sent.push(message); return "wamid"; },
    search: async () => [],
    product: async () => product,
    shop: async () => shop,
    notifyVendor: async (request) => { notified.push(request); },
    customer: async () => ({ reason: "missing" }),
    orders: async () => [],
    optOut: async () => {},
    recordSent: async () => {},
    origin: "https://www.deedyte.com",
  };
}

test("pickup sends a checkout link without an address", async () => {
  const [flow] = deliveryDetailsFlow("16", "2348012345678");
  const sent = [];
  const completion = (id) => payload(id, {
    type: "nfm_reply",
    nfm_reply: { response_json: JSON.stringify({ flow_token: flow.token, product_id: "16", delivery_method: "pickup" }) },
  });
  await processWhatsAppWebhook(completion("pickup-1"), deliveryDeps(sent));
  assert.match(sent[0].body, /Pick up Nike Black Sneakers/);
  assert.match(sent[0].body, /Ada Shoes, Ikeja, Lagos/);
  assert.match(sent[0].body, /Pick up Nike Black Sneakers\n\n/);
  assert.match(sent[0].body, /\n\nQuantity: /);
  assert.match(sent[0].body, /\n\nWe do not take payment on WhatsApp\./);
  assert.doesNotMatch(sent[0].body, / · /);
  assert.match(sent[0].url, /choice=pickup&product=16/);
  assert.equal(sent[0].title, "Continue to Checkout");
  assert.doesNotMatch(sent[0].body, /missing a name/);
  sent.length = 0;
  await processWhatsAppWebhook(completion("pickup-2"), deliveryDeps(sent));
  assert.match(sent[0].body, /already submitted|expired/);
});

test("shipping waits for the product vendor to set the fee", async () => {
  const [flow] = deliveryDetailsFlow("16", "2348012345678");
  const sent = [];
  const notified = [];
  const missing = payload("ship-missing", {
    type: "nfm_reply",
    nfm_reply: { response_json: JSON.stringify({ flow_token: flow.token, product_id: "16", delivery_method: "ship_to_location" }) },
  });
  await processWhatsAppWebhook(missing, deliveryDeps(sent, notified));
  assert.match(sent[0].body, /state/);
  assert.equal(notified.length, 0);
  sent.length = 0;
  const [complete] = deliveryDetailsFlow("16", "2348012345678");
  await processWhatsAppWebhook(payload("ship-ok", {
    type: "nfm_reply",
    nfm_reply: {
      response_json: JSON.stringify({
        flow_token: complete.token,
        product_id: "16",
        delivery_method: "Ship to My Location",
        recipient_name: "Ada",
        address_line_1: "12 Market Road",
        address_line_2: "Suite 4",
        address_line_3: "Near the market",
        state: "Lagos",
        city: "Ikeja",
      }),
    },
  }), deliveryDeps(sent, notified));
  assert.match(sent[0].body, /shipping fee/);
  assert.equal(sent[0].kind, "text");
  assert.equal(notified[0].vendorId, "9");
  assert.equal(notified[0].city, "Ikeja");
  assert.equal(notified[0].address, "12 Market Road");
  assert.equal(notified[0].addressLine2, "Suite 4");
  assert.equal(notified[0].addressLine3, "Near the market");
  assert.equal(confirmShippingFee(complete.token, "8", 500).ok, false);
  const priced = confirmShippingFee(complete.token, "9", 500);
  assert.equal(priced.ok, true);
  assert.equal(priced.total, 15500);
  assert.equal(confirmShippingFee(complete.token, "9", 500).ok, false);
});

test("shop flow delivery completion uses the selected product", async () => {
  const sent = [];
  await processWhatsAppWebhook(payload("shop-pickup", {
    type: "nfm_reply",
    nfm_reply: { response_json: JSON.stringify({ flow_token: "shop-w-abc", product_id: "16", delivery_method: "PICKUP" }) },
  }), deliveryDeps(sent));
  assert.match(sent[0].body, /Pick up Nike Black Sneakers/);
  assert.match(sent[0].url, /choice=pickup&product=16/);
});
