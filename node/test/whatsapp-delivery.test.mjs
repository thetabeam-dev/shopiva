import test from "node:test";
import assert from "node:assert/strict";
import { claimDeliverySession, openDeliverySession, readDeliverySession } from "../dist/whatsapp/delivery.js";
import { deliveryDetailsFlow } from "../dist/whatsapp/replies.js";
import { processWhatsAppWebhook } from "../dist/whatsapp/processor.js";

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
  assert.equal(message.cta, "Enter Delivery Details");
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
  assert.equal(sent.some((message) => message.kind === "buttons" && message.buttons[0].id === "confirm:16"), true);

  sent.length = 0;
  await processWhatsAppWebhook(payload("confirm-1", {
    type: "button_reply",
    button_reply: { id: "confirm:16", title: "Confirm" },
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
  assert.equal(sent[0].kind, "flow");
  assert.equal(sent[0].data.product_id, "16");
  assert.equal(sent[0].data.checkout_session_id, sent[0].token);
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
    button_reply: { id: "confirm:16", title: "Send" },
  }), base);
  assert.equal(sent[0].flowId, "999");
  assert.equal(sent[0].data.product_id, "16");
  assert.ok(sent[0].data.checkout_session_id.startsWith("delivery-16-"));
});

test("a completed delivery form names the saved product and ignores a second submit", async () => {
  process.env.META_DELIVERY_FLOW_ID = "999";
  const [flow] = deliveryDetailsFlow("16", "2348012345678");
  const sent = [];
  const deps = {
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
  };
  const completion = (id) => payload(id, {
    type: "nfm_reply",
    nfm_reply: {
      response_json: JSON.stringify({
        flow_token: flow.token,
        product_id: "16",
        recipient_name: "Ada",
        address: "12 Market Road",
        state: "Lagos",
        city: "Ikeja",
      }),
    },
  });
  await processWhatsAppWebhook(completion("done-1"), deps);
  assert.match(sent[0].body, /Nike Black Sneakers/);
  assert.match(sent[0].body, /₦15,000/);
  assert.match(sent[0].body, /product=16/);
  sent.length = 0;
  await processWhatsAppWebhook(completion("done-2"), deps);
  assert.match(sent[0].body, /already submitted|expired/);
});
