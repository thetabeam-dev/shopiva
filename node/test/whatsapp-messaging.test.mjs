import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  verifyWhatsAppWebhookSignature,
  WhatsAppWebhookVerificationController,
} from "../dist/controllers/webhooks/whatsapp.js";
import { sendWhatsAppMessage } from "../dist/whatsapp/client.js";
import { parseFlowSubmission, parseWebhook } from "../dist/whatsapp/inbound.js";
import { interpretText } from "../dist/whatsapp/intent.js";
import { allowSender, processWhatsAppWebhook } from "../dist/whatsapp/processor.js";
import { supportEmailContent, SUPPORT_INBOX } from "../dist/whatsapp/supportEmail.js";

const config = {
  accessToken: "test-token",
  phoneNumberId: "123",
  wabaId: "",
  appSecret: "secret",
  verifyToken: "verify-me",
  apiVersion: "v23.0",
  siteOrigin: "https://www.deedyte.com",
};

function signedBody(body, secret = "secret") {
  const raw = Buffer.from(JSON.stringify(body));
  const signature = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  return { raw, signature };
}

function textPayload(id, text, from = "2348012345678") {
  return {
    entry: [{
      changes: [{
        field: "messages",
        value: {
          messages: [{
            id,
            from,
            timestamp: "1710000000",
            type: "text",
            text: { body: text },
          }],
        },
      }],
    }],
  };
}

function deps(overrides = {}) {
  const sent = [];
  const claimed = new Set();
  const statuses = [];
  const registrations = new Map();
  return {
    sent,
    statuses,
    registrations,
    claim: async ({ id }) => {
      if (claimed.has(id)) return false;
      claimed.add(id);
      return true;
    },
    status: async (update) => { statuses.push(update); },
    send: async (to, message) => {
      sent.push({ to, message });
      return `wamid.out.${sent.length}`;
    },
    search: async (query) => [{
      id: 9,
      name: "Sample phone",
      price: 50000,
      currency: "NGN",
      quantity: 3,
      thumbnail_url: null,
      path: "/9",
    }].filter((product) => product.name.toLowerCase().includes(query.split(" ")[0].toLowerCase()) || query === "phone"),
    product: async () => null,
    customer: async () => ({ id: "42" }),
    findIdentity: async () => ({ id: "42" }),
    readRegistration: async (phone) => registrations.get(phone) ?? null,
    saveRegistration: async (record) => { registrations.set(record.phone, record); },
    clearRegistration: async (phone) => { registrations.delete(phone); },
    registerCustomer: async (_identity, input) => {
      if (!input.firstName || !input.lastName) return { ok: false, message: "Enter your name." };
      return { ok: true, userId: "77" };
    },
    orders: async (customerId, orderId) => {
      assert.equal(customerId, "42");
      return [{
        id: Number(orderId || 7),
        fulfillmentStatus: "shipped",
        paymentStatus: "paid",
        shippingMethod: "delivery",
        trackingNumber: "TRK1",
        estimatedDelivery: "2026-12-20",
        total: 50000,
        currency: "NGN",
      }];
    },
    optOut: async () => {},
    recordSent: async () => {},
    origin: "https://www.deedyte.com",
    ...overrides,
  };
}

test("webhook verification returns the challenge for the configured token", () => {
  process.env.META_WEBHOOK_VERIFY_TOKEN = "verify-me";
  let status = 0;
  let body = "";
  const response = {
    status(code) { status = code; return this; },
    type() { return this; },
    send(value) { body = value; },
    sendStatus(code) { status = code; },
  };
  WhatsAppWebhookVerificationController({
    query: { "hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "abc" },
  }, response);
  assert.equal(status, 200);
  assert.equal(body, "abc");
});

test("rejects an invalid webhook signature", () => {
  const { raw } = signedBody({ entry: [] });
  assert.equal(verifyWhatsAppWebhookSignature(raw, "sha256=deadbeef", "secret"), false);
  assert.equal(verifyWhatsAppWebhookSignature(raw, undefined, "secret"), false);
});

test("accepts a valid webhook signature", () => {
  const { raw, signature } = signedBody({ hello: true });
  assert.equal(verifyWhatsAppWebhookSignature(raw, signature, "secret"), true);
});

test("incoming shop command opens the shop flow", async () => {
  const gateway = deps();
  await processWhatsAppWebhook(textPayload("m1", "/shop"), gateway);
  assert.equal(gateway.sent.length, 1);
  assert.equal(gateway.sent[0].message.kind, "flow");
  assert.equal(gateway.sent[0].message.flowId, "29745510725068218");
  assert.equal(gateway.sent[0].message.cta, "Start Shopping");
  assert.equal(gateway.sent[0].message.action, "data_exchange");
});

test("Start Shopping opens the signup flow for a new WhatsApp identity", async () => {
  const gateway = deps({
    customer: async () => ({ reason: "missing" }),
    findIdentity: async () => ({ reason: "missing" }),
  });
  await processWhatsAppWebhook({
    entry: [{ changes: [{ value: {
      contacts: [{ wa_id: "2348099990000", profile: { name: "WhatsApp Nick" } }],
      messages: [{
        id: "m1c",
        from: "2348099990000",
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "cmd:shop", title: "Start Shopping" } },
      }],
    } }] }],
  }, gateway);
  assert.equal(gateway.sent[0].message.kind, "flow");
  assert.equal(gateway.sent[0].message.flowId, "1542270517949931");
  assert.equal(gateway.sent[0].message.cta, "Create Account");
  assert.equal(gateway.sent[0].message.screen, undefined);
  assert.doesNotMatch(gateway.sent[0].message.body, /first name/i);
});

test("a new WhatsApp identity is not asked for a name in chat", async () => {
  const gateway = deps({
    customer: async () => ({ reason: "missing" }),
    findIdentity: async () => ({ reason: "missing" }),
  });
  await processWhatsAppWebhook(textPayload("reg1", "/shop", "2348099990000"), gateway);
  await processWhatsAppWebhook(textPayload("reg2", "Ada", "2348099990000"), gateway);
  assert.equal(gateway.sent[0].message.kind, "flow");
  assert.equal(gateway.sent[0].message.flowId, "1542270517949931");
  assert.equal(gateway.sent[0].message.cta, "Create Account");
  assert.doesNotMatch(gateway.sent.map((item) => item.message.body || "").join("\n"), /What's your first name|What's your last name/);
});

test("an existing WhatsApp identity is not registered again", async () => {
  const gateway = deps();
  await processWhatsAppWebhook(textPayload("exist1", "/shop"), gateway);
  assert.equal(gateway.sent[0].message.kind, "flow");
  assert.equal(gateway.sent[0].message.cta, "Start Shopping");
  assert.equal(gateway.registrations.size, 0);
});

test("Start Shopping opens the shop flow", async () => {
  const gateway = deps();
  await processWhatsAppWebhook({
    entry: [{ changes: [{ value: { messages: [{
      id: "m1b",
      from: "2348012345678",
      type: "interactive",
      interactive: { type: "button_reply", button_reply: { id: "cmd:shop", title: "Start Shopping" } },
    }] } }] }],
  }, gateway);
  assert.equal(gateway.sent.length, 1);
  assert.equal(gateway.sent[0].message.kind, "flow");
  assert.equal(gateway.sent[0].message.flowId, "29745510725068218");
  assert.equal(gateway.sent[0].message.cta, "Start Shopping");
  assert.equal(gateway.sent[0].message.action, "data_exchange");
  assert.equal(gateway.sent[0].message.screen, undefined);
  assert.match(gateway.sent[0].message.token, /^shop-w-/);
});

test("shop flow is sent as a WhatsApp interactive flow message", async () => {
  let payload;
  await sendWhatsAppMessage("2348012345678", {
    kind: "flow",
    body: "Discover products from DeeDyte.",
    flowId: "1542270517949931",
    cta: "Start Shopping",
    token: "shop-1",
    action: "data_exchange",
  }, config, async (_url, init) => {
    payload = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.flow" }] }) };
  });
  assert.equal(payload.type, "interactive");
  assert.equal(payload.interactive.type, "flow");
  assert.equal(payload.interactive.action.name, "flow");
  assert.equal(payload.interactive.action.parameters.flow_message_version, "3");
  assert.equal(payload.interactive.action.parameters.flow_id, "1542270517949931");
  assert.equal(payload.interactive.action.parameters.flow_cta, "Start Shopping");
  assert.equal(payload.interactive.action.parameters.flow_token, "shop-1");
  assert.equal(payload.interactive.action.parameters.flow_action, "data_exchange");
  assert.equal(payload.interactive.action.parameters.flow_action_payload, undefined);
});

test("unknown commands get a fallback with the command list", async () => {
  const gateway = deps();
  await processWhatsAppWebhook(textPayload("m2", "/nope"), gateway);
  assert.match(gateway.sent[0].message.body, /\/shop/);
});

test("product search requests return catalogue rows", async () => {
  const gateway = deps();
  assert.deepEqual(interpretText("I want to buy a phone"), { type: "search", query: "phone" });
  await processWhatsAppWebhook(textPayload("m3", "I want to buy a phone"), gateway);
  assert.equal(gateway.sent.some((item) => item.message.kind === "list"), true);
});

test("order lookup uses the linked customer and hides other accounts", async () => {
  const gateway = deps();
  await processWhatsAppWebhook(textPayload("m4", "/orders"), gateway);
  assert.match(gateway.sent[0].message.body, /#7/);
  assert.match(gateway.sent[0].message.body, /shipped/);
});

test("interactive button replies route to the command", async () => {
  const gateway = deps();
  await processWhatsAppWebhook({
    entry: [{
      changes: [{
        value: {
          messages: [{
            id: "m5",
            from: "2348012345678",
            type: "interactive",
            interactive: { type: "button_reply", button_reply: { id: "cmd:help", title: "Help" } },
          }],
        },
      }],
    }],
  }, gateway);
  assert.match(gateway.sent[0].message.body, /\/orders/);
});

test("orders menu button returns the linked orders", async () => {
  const gateway = deps();
  await processWhatsAppWebhook({
    entry: [{
      changes: [{
        value: {
          messages: [{
            id: "m5b",
            from: "2348012345678",
            type: "interactive",
            interactive: { type: "button_reply", button_reply: { id: "cmd:orders", title: "View My Orders" } },
          }],
        },
      }],
    }],
  }, gateway);
  assert.match(gateway.sent[0].message.body, /#7/);
});

test("flow submission parsing keeps the flow token", () => {
  const parsed = parseFlowSubmission(JSON.stringify({
    flow_token: "delivery-19",
    zone: "Lagos",
  }));
  assert.equal(parsed.flowToken, "delivery-19");
  assert.equal(parsed.values.zone, "Lagos");
  const { messages } = parseWebhook({
    entry: [{
      changes: [{
        value: {
          messages: [{
            id: "m6",
            from: "2348012345678",
            type: "interactive",
            interactive: {
              type: "nfm_reply",
              nfm_reply: { response_json: JSON.stringify({ flow_token: "address-2" }) },
            },
          }],
        },
      }],
    }],
  });
  assert.equal(messages[0].content.kind, "flow");
});

test("duplicate webhook events are processed once", async () => {
  const gateway = deps();
  const payload = textPayload("m7", "/about");
  await processWhatsAppWebhook(payload, gateway);
  await processWhatsAppWebhook(payload, gateway);
  assert.equal(gateway.sent.length, 1);
});

test("failed outgoing messages reject without a message id", async () => {
  await assert.rejects(
    () => sendWhatsAppMessage("2348012345678", { kind: "text", body: "Hi" }, config, async () => ({
      ok: false,
      status: 400,
      json: async () => ({}),
    })),
    /HTTP 400/,
  );
});

test("flow submission with two products sends a list without images", async () => {
  const gateway = deps({
    search: async () => [
      { id: 1, name: "Phone A", price: 10, currency: "NGN", quantity: 1, thumbnail_url: "https://cdn.example/a.jpg", path: "/1" },
      { id: 2, name: "Phone B", price: 20, currency: "NGN", quantity: 1, thumbnail_url: "https://cdn.example/b.jpg", path: "/2" },
    ],
  });
  await processWhatsAppWebhook({
    entry: [{
      changes: [{
        value: {
          messages: [{
            id: "m-flow",
            from: "2348012345678",
            type: "interactive",
            interactive: {
              type: "nfm_reply",
              nfm_reply: { response_json: JSON.stringify({ flow_token: "01234", product: "phone" }) },
            },
          }],
        },
      }],
    }],
  }, gateway);
  assert.equal(gateway.sent[0].message.kind, "list");
  assert.equal(gateway.sent.some((item) => item.message.kind === "image"), false);
  assert.equal(gateway.sent[0].message.rows.length, 2);
});

test("BSUID-only Start Shopping opens the signup flow", async () => {
  const gateway = deps({
    customer: async () => ({ reason: "missing" }),
    findIdentity: async (identity) => {
      assert.equal(identity.phone, "");
      assert.equal(identity.bsuid, "bsuid-only-user");
      return { reason: "missing" };
    },
  });
  await processWhatsAppWebhook({
    entry: [{ changes: [{ value: {
      contacts: [{ user_id: "bsuid-only-user" }],
      messages: [{
        id: "m-bsuid",
        from_user_id: "bsuid-only-user",
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "cmd:shop", title: "Start Shopping" } },
      }],
    } }] }],
  }, gateway);
  assert.equal(gateway.sent[0].to, "bsuid-only-user");
  assert.equal(gateway.sent[0].message.kind, "flow");
  assert.equal(gateway.sent[0].message.flowId, "1542270517949931");
  assert.equal(gateway.sent[0].message.cta, "Create Account");
});

test("Explore DeeDyte Now opens the FAQ flow", async () => {
  const gateway = deps();
  await processWhatsAppWebhook({
    entry: [{ changes: [{ value: { messages: [{
      id: "m-faq",
      from: "2348012345678",
      type: "interactive",
      interactive: { type: "button_reply", button_reply: { id: "cmd:faqs", title: "Explore DeeDyte Now" } },
    }] } }] }],
  }, gateway);
  assert.equal(gateway.sent[0].message.kind, "flow");
  assert.equal(gateway.sent[0].message.flowId, "1031321023380128");
  assert.equal(gateway.sent[0].message.action, "navigate");
  assert.equal(gateway.sent[0].message.screen, "WELCOME_SCREEN");
  assert.equal(gateway.sent[0].message.cta, "Explore DeeDyte");
});

test("database lookup failure does not open the flow", async () => {
  const gateway = deps({
    findIdentity: async () => {
      throw new Error("database unavailable");
    },
  });
  await processWhatsAppWebhook({
    entry: [{ changes: [{ value: { messages: [{
      id: "m-db",
      from: "2348012345678",
      type: "interactive",
      interactive: { type: "button_reply", button_reply: { id: "cmd:shop", title: "Start Shopping" } },
    }] } }] }],
  }, gateway);
  assert.equal(gateway.sent[0].message.kind, "text");
  assert.match(gateway.sent[0].message.body, /couldn't open the shop/);
});

test("invalid Flow ID is reported by the Cloud API", async () => {
  await assert.rejects(
    () => sendWhatsAppMessage("2348012345678", {
      kind: "flow",
      body: "Open your DeeDyte dashboard.",
      flowId: "0",
      cta: "Start Shopping",
      token: "shop-1",
      action: "data_exchange",
    }, config, async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: "Invalid flow id", error_data: { details: "flow_id is invalid" } } }),
    })),
    /Invalid flow id/,
  );
});

test("support form email includes the message for the admin inbox", () => {
  assert.equal(SUPPORT_INBOX, "admin@deedyte.com");
  const content = supportEmailContent({
    name: "Ada Okeke",
    email: "ada@example.com",
    topic: "order_support",
    message: "Order 42 has not arrived.",
    whatsapp: "2348012345678",
  });
  assert.ok(content);
  assert.equal(content.subject, "WhatsApp support: Order support");
  assert.equal(content.replyTo, "ada@example.com");
  assert.match(content.text, /Order 42 has not arrived\./);
  assert.equal(supportEmailContent({
    name: "",
    email: "ada@example.com",
    topic: "account",
    message: "Hello",
    whatsapp: "",
  }), null);
});

test("rate limit stops a sender after 20 messages in a minute", () => {
  const phone = "2348099999999";
  for (let i = 0; i < 20; i += 1) assert.equal(allowSender(phone, 1_000), true);
  assert.equal(allowSender(phone, 1_000), false);
});
