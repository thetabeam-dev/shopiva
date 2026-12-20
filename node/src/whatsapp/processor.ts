import type { OutboundMessage } from "./client.js";
import { sendWhatsAppMessage } from "./client.js";
import { getMessagingConfig } from "./config.js";
import { discoverProducts, searchByCategorySelection } from "../search/discover.js";
import { findCustomerByIdentity } from "./customerIdentity.js";
import { looksLikeRefinement } from "../search/interpret.js";
import {
  claimInboundMessage,
  findProduct,
  linkCustomer,
  listCustomerOrders,
  type LinkedCustomer,
  optOutMarketing,
  recordOutbound,
  recordStatus,
  searchProducts,
} from "./data.js";
import { isWhatsAppOptOutReply, parseFlowSubmission, parseWebhook, type InboundMessage, type WebhookPayload } from "./inbound.js";
import { claimDeliverySession, readDeliverySession } from "./delivery.js";
import { claimCheckoutToken, confirmShippingFee, deliveryChoice, loadProductShop, notifyVendorOfShipping, openShippingRequest, readShippingRequest, type ProductShop } from "./shipping.js";
import { cityBelongsToState } from "../data/ngLocations.js";
import { buyerFromWhatsApp, checkoutUrlWithBuyer } from "./checkoutPrefill.js";
import { authenticatedWhatsAppUrl } from "../services/whatsappMagicLink.js";
import { rememberWhatsAppProfile } from "./profileName.js";
import {
  FIRST_NAME_PROMPT,
  LAST_NAME_PROMPT,
  cleanRegistrationName,
  clearChatRegistration,
  readChatRegistration,
  registrationNameError,
  saveChatRegistration,
  type ChatRegistration,
} from "./chatRegistration.js";
import { registerWhatsAppCustomerFromIdentity } from "./registerCustomer.js";
import { issueCheckoutLink } from "./checkoutLink.js";
import { validateFlowProductConfiguration } from "./flowProductOptions.js";
import { interpretReplyId, interpretText, type Intent } from "./intent.js";
import { sendSupportEmail } from "./supportEmail.js";
import {
  flowReceivedReply,
  flowSearchQuery,
  identityReply,
  mediaReply,
  orderReplies,
  deliveryDetailsFlow,
  pickupCheckoutReply,
  shippingCheckoutReply,
  shippingRequestedReply,
  productDetailReply,
  productReplies,
  openShopFlow,
  openFaqFlow,
  menuReply,
  staticReplies,
  type OrderHit,
  type ProductHit,
} from "./replies.js";

const hits = new Map<string, number[]>();

export function allowSender(phone: string, now = Date.now()): boolean {
  const recent = (hits.get(phone) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= 20) {
    hits.set(phone, recent);
    return false;
  }
  recent.push(now);
  hits.set(phone, recent);
  return true;
}

export type MessagingDeps = {
  claim: typeof claimInboundMessage;
  status: typeof recordStatus;
  send: typeof sendWhatsAppMessage;
  search: (query: string) => Promise<ProductHit[]>;
  discover?: (from: string, text: string) => Promise<ProductHit[]>;
  product: (id: string) => Promise<ProductHit | null>;
  customer: typeof linkCustomer;
  findIdentity?: (identity: { phone: string; bsuid: string }) => Promise<LinkedCustomer>;
  readRegistration?: (phone: string, bsuid: string) => Promise<ChatRegistration | null>;
  saveRegistration?: (record: ChatRegistration) => Promise<void>;
  clearRegistration?: (phone: string, bsuid: string) => Promise<void>;
  registerCustomer?: (identity: { phone: string; bsuid: string }, input: { firstName: string; lastName: string }) => Promise<{ ok: true; userId?: string } | { ok: false; message: string }>;
  orders: (customerId: string, orderId?: string) => Promise<OrderHit[]>;
  categorySearch?: (categoryId: string, subcategoryId: string) => Promise<ProductHit[]>;
  shop?: (productId: string) => Promise<ProductShop | null>;
  notifyVendor?: (request: Parameters<typeof notifyVendorOfShipping>[0]) => Promise<void>;
  optOut: typeof optOutMarketing;
  recordSent: typeof recordOutbound;
  origin: string;
};

function defaultDeps(): MessagingDeps {
  return {
    claim: claimInboundMessage,
    status: recordStatus,
    send: sendWhatsAppMessage,
    search: searchProducts,
    discover: discoverProducts,
    product: findProduct,
    shop: loadProductShop,
    notifyVendor: notifyVendorOfShipping,
    customer: linkCustomer,
    findIdentity: findCustomerByIdentity,
    readRegistration: readChatRegistration,
    saveRegistration: saveChatRegistration,
    clearRegistration: clearChatRegistration,
    registerCustomer: registerWhatsAppCustomerFromIdentity,
    orders: listCustomerOrders,
    optOut: optOutMarketing,
    recordSent: recordOutbound,
    origin: getMessagingConfig().siteOrigin,
  };
}

function flowField(values: Record<string, unknown>, key: string): string {
  const value = values[key];
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  return "";
}

function preview(message: InboundMessage): string {
  const content = message.content;
  if (content.kind === "text") return content.text;
  if (content.kind === "button" || content.kind === "list") return content.title;
  if (content.kind === "flow") return "flow";
  return content.kind;
}

async function openShop(message: InboundMessage, deps: MessagingDeps): Promise<OutboundMessage[]> {
  const identity = { phone: message.from, bsuid: message.bsuid || "" };
  console.info(JSON.stringify({
    event: "whatsapp.start_shopping",
    messageId: message.id,
    hasPhone: Boolean(identity.phone),
    hasBsuid: Boolean(identity.bsuid),
    content: message.content.kind,
  }));
  console.info(JSON.stringify({
    event: "whatsapp.customer_lookup_started",
    hasPhone: Boolean(identity.phone),
    hasBsuid: Boolean(identity.bsuid),
  }));
  try {
    const linked = deps.findIdentity
      ? await deps.findIdentity(identity)
      : await deps.customer(identity.phone || identity.bsuid);
    const existing = "id" in linked;
    console.info(JSON.stringify({
      event: "whatsapp.customer_lookup_completed",
      result: existing ? "existing" : linked.reason,
      screen: existing ? "WELCOME" : "SIGNUP",
    }));
    if (!existing) return beginChatRegistration(message, deps);
    return openShopFlow(identity, "WELCOME", linked.id);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.customer_lookup_failed",
      error: error instanceof Error ? error.message : "lookup failed",
    }));
    return [{ kind: "text", body: "I couldn't open the shop just now. Reply /shop again in a moment." }];
  }
}

async function beginChatRegistration(message: InboundMessage, deps: MessagingDeps): Promise<OutboundMessage[]> {
  const save = deps.saveRegistration;
  if (!save) return [{ kind: "text", body: FIRST_NAME_PROMPT }];
  await save({
    phone: message.from,
    bsuid: message.bsuid || "",
    firstName: "",
    step: "first_name",
  });
  return [{ kind: "text", body: FIRST_NAME_PROMPT }];
}

async function continueChatRegistration(
  message: InboundMessage,
  text: string,
  pending: ChatRegistration,
  deps: MessagingDeps,
): Promise<OutboundMessage[]> {
  const save = deps.saveRegistration ?? saveChatRegistration;
  const clear = deps.clearRegistration ?? clearChatRegistration;
  const register = deps.registerCustomer ?? registerWhatsAppCustomerFromIdentity;
  if (pending.step === "first_name") {
    const error = registrationNameError(text, "first");
    if (error) return [{ kind: "text", body: error }];
    await save({
      phone: message.from || pending.phone,
      bsuid: message.bsuid || pending.bsuid,
      firstName: cleanRegistrationName(text),
      step: "last_name",
    });
    return [{ kind: "text", body: LAST_NAME_PROMPT }];
  }
  const error = registrationNameError(text, "last");
  if (error) return [{ kind: "text", body: error }];
  const created = await register(
    { phone: message.from || pending.phone, bsuid: message.bsuid || pending.bsuid },
    { firstName: pending.firstName, lastName: cleanRegistrationName(text) },
  );
  if (!created.ok) return [{ kind: "text", body: created.message }];
  await clear(message.from || pending.phone, message.bsuid || pending.bsuid);
  const identity = { phone: message.from, bsuid: message.bsuid || "" };
  return [
    { kind: "text", body: "Your DeeDyte account is ready." },
    ...await openShopFlow(identity, "WELCOME", created.userId ?? null),
  ];
}

async function repliesFor(message: InboundMessage, deps: MessagingDeps): Promise<OutboundMessage[]> {
  const content = message.content;
  if (content.kind === "text" && isWhatsAppOptOutReply(content.text)) {
    await deps.optOut(message.from);
    return [{ kind: "text", body: "You are opted out of DeeDyte marketing messages on WhatsApp." }];
  }
  const pending = deps.readRegistration
    ? await deps.readRegistration(message.from, message.bsuid || "")
    : null;
  if (pending && content.kind === "text" && !/^\/shop\b/i.test(content.text.trim())) {
    return continueChatRegistration(message, content.text, pending, deps);
  }
  if (pending && content.kind === "text" && /^\/shop\b/i.test(content.text.trim())) {
    return [{ kind: "text", body: pending.step === "last_name" ? LAST_NAME_PROMPT : FIRST_NAME_PROMPT }];
  }
  if (content.kind === "button" && content.id === "cmd:shop") {
    return openShop(message, deps);
  }
  if (content.kind === "button" && content.id === "cmd:faqs") {
    return openFaqFlow();
  }
  if (content.kind === "flow") {
    const submission = parseFlowSubmission(content.responseJson);
    console.info(JSON.stringify({
      event: "whatsapp.flow_submission",
      messageId: message.id,
      flowToken: submission.flowToken,
    }));
    if (submission.flowToken?.startsWith("faq-")) {
      const section = flowField(submission.values, "section");
      if (section === "CONTACT_SUPPORT") {
        try {
          const sent = await sendSupportEmail({
            name: flowField(submission.values, "full_name"),
            email: flowField(submission.values, "email"),
            topic: flowField(submission.values, "topic"),
            message: flowField(submission.values, "message"),
            whatsapp: message.from || message.bsuid,
          });
          if (!sent) {
            return [{ kind: "text", body: "Add your name, email, and message, then send it again." }];
          }
          console.info(JSON.stringify({ event: "whatsapp.support_email_sent", messageId: message.id }));
          return [{ kind: "text", body: "We received your message. DeeDyte support will reply by email." }];
        } catch (error) {
          console.error(JSON.stringify({
            event: "whatsapp.support_email_failed",
            messageId: message.id,
            error: error instanceof Error ? error.message : "send failed",
          }));
          return [{ kind: "text", body: "We couldn't send your message just now. Email admin@deedyte.com directly." }];
        }
      }
      return menuReply("You can keep exploring DeeDyte or start shopping.");
    }
    if (submission.flowToken?.startsWith("fee-")) {
      const sessionId = submission.flowToken.slice("fee-".length);
      const pendingFee = readShippingRequest(sessionId);
      if (!pendingFee) {
        return [{ kind: "text", body: "This shipping fee request has expired. Ask the buyer to choose shipping again." }];
      }
      const rawFee = ["shipping_fee", "fee", "shipping_price", "price"]
        .map((key) => flowField(submission.values, key))
        .find((value) => value.length > 0) ?? "";
      const fee = Number(rawFee.replace(/[^\d.]/g, ""));
      const saved = confirmShippingFee(sessionId, pendingFee.vendorId, fee);
      if (!saved.ok) return [{ kind: "text", body: saved.reason }];
      const priced = await deps.product(pendingFee.productId);
      if (!priced) return [{ kind: "text", body: "That product is no longer available." }];
      const checkout = shippingCheckoutReply(priced, saved.request.shippingFee ?? fee, saved.total, deps.origin, {
        name: pendingFee.recipientName,
        street: pendingFee.address,
        addressLine2: pendingFee.addressLine2,
        addressLine3: pendingFee.addressLine3,
        city: pendingFee.city,
        state: pendingFee.state,
      }, {
        quantity: Number(pendingFee.quantityLabel) || 1,
        ...(pendingFee.variantId ? { variantId: pendingFee.variantId } : {}),
        ...(pendingFee.inventoryId ? { inventoryId: pendingFee.inventoryId } : {}),
        ...(pendingFee.variantLabel ? { variantLabel: pendingFee.variantLabel } : {}),
      });
      const buyer = await buyerFromWhatsApp({ phone: pendingFee.phone });
      const checkoutMessage = checkout[0]!;
      let linkId = "";
      try {
        linkId = await issueCheckoutLink(pendingFee.phone);
      } catch (error) {
        console.error(JSON.stringify({
          event: "whatsapp.checkout_link_issue_failed",
          error: error instanceof Error ? error.message : "issue failed",
        }));
        await deps.send(pendingFee.phone, {
          kind: "text",
          body: "Checkout could not be opened just now. Please try again.",
        });
        return [{ kind: "text", body: "The buyer has the checkout button." }];
      }
      await deps.send(pendingFee.phone, checkoutMessage.kind === "cta"
        ? { ...checkoutMessage, url: await authenticatedWhatsAppUrl(pendingFee.phone, checkoutUrlWithBuyer(checkoutMessage.url, buyer, linkId)) }
        : checkoutMessage);
      return [{ kind: "text", body: "The buyer has the checkout button." }];
    }
    if (flowField(submission.values, "action") === "PRODUCT_SELECTED") {
      const selectedId = flowField(submission.values, "product_id");
      if (!selectedId || selectedId === "0") {
        return [{ kind: "text", body: "Choose a product from the list, then select it." }];
      }
      const selected = await deps.product(selectedId);
      if (!selected) return [{ kind: "text", body: "That product is no longer available." }];
      return [
        ...productDetailReply(selected, deps.origin),
        ...deliveryDetailsFlow(String(selected.id), message.from),
      ];
    }
    if (submission.flowToken?.startsWith("delivery-")) {
      const submittedId = flowField(submission.values, "product_id");
      const pending = readDeliverySession(submission.flowToken, submittedId);
      if (!pending) {
        return [{ kind: "text", body: "This delivery form has expired or was already submitted. Choose the product again." }];
      }
      return fulfillDelivery(
        pending.productId,
        pending.phone,
        submission.flowToken,
        submission.values,
        deps,
        () => Boolean(claimDeliverySession(submission.flowToken ?? "", submittedId)),
        message,
      );
    }
    if (deliveryChoice(submission.values) && flowField(submission.values, "product_id") && submission.flowToken) {
      const token = submission.flowToken;
      return fulfillDelivery(
        flowField(submission.values, "product_id"),
        message.from,
        token,
        submission.values,
        deps,
        () => claimCheckoutToken(token),
        message,
      );
    }
    if (flowField(submission.values, "search_type") === "AI_PRODUCT_SEARCH") {
      const query = flowField(submission.values, "search_query");
      const maxLength = Number(process.env.SEARCH_QUERY_MAX_LENGTH ?? 500);
      if (!query || query.length > maxLength) {
        return [{ kind: "text", body: "Send a short description of the product you want, then try again." }];
      }
      const products = deps.discover
        ? await deps.discover(message.from, query)
        : await deps.search(query);
      console.info(JSON.stringify({
        event: "whatsapp.ai_search",
        messageId: message.id,
        count: products.length,
      }));
      if (products.length === 0) {
        return [{
          kind: "text",
          body: "I couldn't find a product that matches that description. Try another description, or send /shop to browse by category.",
        }];
      }
      return presentProducts(products, deps.origin);
    }
    const categoryId = flowField(submission.values, "category_id");
    const subcategoryKey = flowField(submission.values, "subcategory_id");
    const categorySearch = flowField(submission.values, "search_type") === "CATEGORY_SEARCH";
    if (categoryId && subcategoryKey && (categorySearch || !flowField(submission.values, "search_type"))) {
      const selected = deps.categorySearch
        ? await deps.categorySearch(categoryId, subcategoryKey)
        : await searchByCategorySelection(categoryId, subcategoryKey);
      console.info(JSON.stringify({
        event: "whatsapp.flow_products",
        messageId: message.id,
        categoryId,
        subcategoryKey,
        count: selected.length,
      }));
      if (selected.length === 0) {
        return [{ kind: "text", body: "No products are available for that product type yet." }];
      }
      return presentProducts(selected, deps.origin);
    }
    const query = flowSearchQuery(submission.values);
    if (!query) return flowReceivedReply(submission.flowToken);
    const products = deps.discover
      ? await deps.discover(message.from, query)
      : await deps.search(query);
    return productReplies(products, deps.origin);
  }
  if (content.kind === "text" && /^\/shop\b/i.test(content.text.trim())) {
    return openShop(message, deps);
  }
  if (content.kind !== "text" && content.kind !== "button" && content.kind !== "list") {
    return mediaReply();
  }

  const intent: Intent = content.kind === "text"
    ? interpretText(content.text)
    : interpretReplyId(content.id, content.title);
  return respond(intent, message, content.kind === "text" ? content.text : content.title, deps);
}

async function respond(intent: Intent, message: InboundMessage, text: string, deps: MessagingDeps): Promise<OutboundMessage[]> {
  const from = message.from;
  if (intent.type === "greeting") return staticReplies("greeting");
  if (intent.type === "help" || (intent.type === "command" && (intent.command === "help" || intent.command === "support"))) {
    return staticReplies(intent.type === "command" && intent.command === "support" ? "support" : "help");
  }
  if (intent.type === "payment" || (intent.type === "command" && intent.command === "payments")) {
    return staticReplies("payments");
  }
  if (intent.type === "command" && intent.command === "returns") return staticReplies("returns");
  if (intent.type === "command" && intent.command === "about") return staticReplies("about");
  if (intent.type === "command" && intent.command === "faqs") return openFaqFlow();
  if (intent.type === "fallback" && deps.discover && looksLikeRefinement(text)) {
    const products = await deps.discover(from, text);
    if (products.length > 0) return productReplies(products, deps.origin);
  }
  if (intent.type === "fallback") return staticReplies("fallback");
  if (intent.type === "command" && intent.command === "shop") {
    return openShop(message, deps);
  }
  if (intent.type === "search") {
    const products = deps.discover
      ? await deps.discover(from, text)
      : await deps.search(intent.query);
    return productReplies(products, deps.origin);
  }
  if (intent.type === "product" || intent.type === "confirm") {
    const product = await deps.product(intent.id);
    if (!product) return [{ kind: "text", body: "That product is no longer available." }];
    return [
      ...productDetailReply(product, deps.origin),
      ...deliveryDetailsFlow(String(product.id), from),
    ];
  }
  if (intent.type === "order_status" || (intent.type === "command" && (intent.command === "orders" || intent.command === "track"))) {
    const linked = await deps.customer(from);
    if ("reason" in linked) return identityReply(linked.reason, deps.origin);
    const orderId = intent.type === "command" ? intent.argument : "";
    const detailsUrl = await authenticatedWhatsAppUrl(from, `${deps.origin}/activities/orders`);
    return orderReplies(await deps.orders(linked.id, orderId), deps.origin, detailsUrl);
  }
  return staticReplies("fallback");
}

async function fulfillDelivery(
  productId: string,
  phone: string,
  sessionId: string,
  values: Record<string, unknown>,
  deps: MessagingDeps,
  claim: () => boolean,
  message?: InboundMessage,
): Promise<OutboundMessage[]> {
  const choice = deliveryChoice(values);
  const product = await deps.product(productId);
  if (!product) return [{ kind: "text", body: "That product is no longer available." }];
  const variantId = flowField(values, "variant_id");
  const attr1 = flowField(values, "attr_1");
  const hasSelection = Boolean((variantId && variantId !== "none") || (attr1 && attr1 !== "none"));
  const validated = hasSelection
    ? await validateFlowProductConfiguration({
        productId,
        variantId,
        quantity: flowField(values, "quantity") || "1",
        attr1,
        attr2: flowField(values, "attr_2"),
        attr3: flowField(values, "attr_3"),
        attr4: flowField(values, "attr_4"),
        attr5: flowField(values, "attr_5"),
        attr6: flowField(values, "attr_6"),
      })
    : null;
  if (validated && !validated.ok && !validated.detailMissing) return [{ kind: "text", body: validated.message }];
  const quantity = Number(flowField(values, "quantity") || "1");
  const selection = validated?.ok
    ? validated.selection
    : {
        quantity: Number.isInteger(quantity) && quantity > 0 ? quantity : 1,
        variantId,
        inventoryId: "",
        variantLabel: "",
        unitPrice: product.price,
        stock: product.quantity,
        totalPrice: product.price != null ? product.price * (Number.isInteger(quantity) && quantity > 0 ? quantity : 1) : null,
      };
  const pricedProduct = {
    ...product,
    price: selection.unitPrice ?? product.price,
    quantity: selection.stock || product.quantity,
  };
  const shop = deps.shop ? await deps.shop(productId) : await loadProductShop(productId);
  if (!shop) return [{ kind: "text", body: "This product is not linked to a shop yet." }];
  if (choice === "pickup") {
    if (!claim()) return [{ kind: "text", body: "This delivery form was already submitted." }];
    const buyer = await buyerFromWhatsApp({
      phone,
      bsuid: message?.bsuid ?? "",
      profileName: message?.profileName ?? "",
    });
    let linkId = "";
    try {
      linkId = await issueCheckoutLink(phone);
    } catch (error) {
      console.error(JSON.stringify({
        event: "whatsapp.checkout_link_issue_failed",
        error: error instanceof Error ? error.message : "issue failed",
      }));
      return [{ kind: "text", body: "Checkout could not be opened just now. Please try again." }];
    }
    const replies = [];
    for (const reply of pickupCheckoutReply(pricedProduct, shop.location, deps.origin, selection)) {
      if (reply.kind === "cta") {
        replies.push({
          ...reply,
          url: await authenticatedWhatsAppUrl(phone, checkoutUrlWithBuyer(reply.url, buyer, linkId)),
        });
      } else {
        replies.push(reply);
      }
    }
    return replies;
  }
  if (choice !== "ship") return [{ kind: "text", body: "Choose pickup or ship to your location." }];
  const state = flowField(values, "state");
  const city = flowField(values, "city") || flowField(values, "area");
  if (!cityBelongsToState(state, city)) {
    return [{ kind: "text", body: "Choose a state, then choose a city in that state." }];
  }
  if (!claim()) return [{ kind: "text", body: "This delivery form was already submitted." }];
  const request = openShippingRequest({
    sessionId,
    productId,
    phone,
    shopId: shop.shopId,
    vendorId: shop.vendorId,
    productPrice: pricedProduct.price,
    currency: product.currency,
    recipientName: flowField(values, "recipient_name"),
    address: flowField(values, "address_line_1") || flowField(values, "address") || flowField(values, "street_address"),
    addressLine2: flowField(values, "address_line_2"),
    addressLine3: flowField(values, "address_line_3"),
    city: flowField(values, "city") || flowField(values, "area"),
    state: flowField(values, "state"),
    instructions: flowField(values, "instructions"),
    productName: product.name,
    productImage: product.thumbnail_url || "",
    quantityLabel: String(selection.quantity),
    ...(selection.variantId ? { variantId: selection.variantId } : {}),
    ...(selection.inventoryId ? { inventoryId: selection.inventoryId } : {}),
    ...(selection.variantLabel ? { variantLabel: selection.variantLabel } : {}),
  });
  try {
    await (deps.notifyVendor ?? notifyVendorOfShipping)(request);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.vendor_notify_failed",
      error: error instanceof Error ? error.message : "notify failed",
    }));
  }
  return shippingRequestedReply(pricedProduct);
}

function presentProducts(products: ProductHit[], origin: string): OutboundMessage[] {
  return productReplies(products, origin);
}

async function deliver(to: string, messages: OutboundMessage[], deps: MessagingDeps): Promise<void> {
  let sent = 0;
  for (const message of messages) {
    try {
      const id = await deps.send(to, message);
      const body = message.kind === "text" || message.kind === "buttons" || message.kind === "list" || message.kind === "flow" || message.kind === "carousel" || message.kind === "cta"
        ? message.body
        : message.kind;
      await deps.recordSent({ id, to, type: message.kind, body });
      sent += 1;
    } catch (error) {
      if (message.kind === "image") {
        console.error(JSON.stringify({
          event: "whatsapp.reply_failed",
          error: error instanceof Error ? error.message : "send failed",
        }));
        continue;
      }
      if (sent === 0) throw error;
      console.error(JSON.stringify({
        event: "whatsapp.reply_failed",
        error: error instanceof Error ? error.message : "send failed",
      }));
      return;
    }
  }
}

export async function processWhatsAppWebhook(
  payload: WebhookPayload,
  deps: MessagingDeps = defaultDeps(),
): Promise<void> {
  const { messages, statuses } = parseWebhook(payload);
  for (const status of statuses) {
    await deps.status({
      id: status.id,
      status: status.status,
      ...(status.recipient ? { recipient: status.recipient } : {}),
      ...(status.error ? { error: status.error } : {}),
    });
    console.info(JSON.stringify({
      event: "whatsapp.status",
      messageId: status.id,
      status: status.status,
    }));
  }
  for (const message of messages) {
    const claimed = await deps.claim({
      id: message.id,
      from: message.from,
      type: message.type,
      body: preview(message),
    });
    if (!claimed) continue;
    if (message.profileName) {
      await rememberWhatsAppProfile(message.from, message.profileName);
    }
    if (!allowSender(message.from || message.bsuid)) {
      console.info(JSON.stringify({ event: "whatsapp.rate_limited", messageId: message.id }));
      continue;
    }
    try {
      await deliver(message.from || message.bsuid, await repliesFor(message, deps), deps);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "send failed";
      console.error(JSON.stringify({
        event: "whatsapp.reply_failed",
        messageId: message.id,
        error: detail,
      }));
      let fallback: OutboundMessage = {
        kind: "text",
        body: "I couldn't open the shop just now. Reply /shop again in a moment.",
      };
      if (message.content.kind === "flow") {
        const submission = parseFlowSubmission(message.content.responseJson);
        const fromToken = submission.flowToken?.startsWith("delivery-")
          ? submission.flowToken.split("-")[1] ?? ""
          : "";
        const productId = flowField(submission.values, "product_id") || fromToken;
        if (productId && deliveryChoice(submission.values) === "pickup") {
          fallback = {
            kind: "cta",
            body: "Pick up this order on DeeDyte. We do not take payment on WhatsApp.",
            title: "Checkout Now",
            url: await authenticatedWhatsAppUrl(
              message.from,
              `${deps.origin}/checkouts?choice=pickup&product=${encodeURIComponent(productId)}&src=wa`,
            ),
          };
        } else if (productId) {
          fallback = {
            kind: "text",
            body: "Hold on. The vendor is setting the shipping fee. Your checkout button will arrive here when it is ready.",
          };
        }
      }
      try {
        await deliver(message.from, [fallback], deps);
      } catch (fallbackError) {
        console.error(JSON.stringify({
          event: "whatsapp.reply_failed",
          messageId: message.id,
          error: fallbackError instanceof Error ? fallbackError.message : "fallback failed",
        }));
      }
    }
  }
}
