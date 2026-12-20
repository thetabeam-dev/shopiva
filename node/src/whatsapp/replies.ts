import type { OutboundMessage } from "./client.js";
import { getMessagingConfig } from "./config.js";
import { openDeliverySession } from "./delivery.js";
import { rememberFlowSession } from "./flowSession.js";

const MENU: OutboundMessage = {
  kind: "buttons",
  body: "What would you like to do?",
  buttons: [
    { id: "cmd:shop", title: "Start Shopping" },
    { id: "cmd:faqs", title: "Explore DeeDyte Now" },
  ],
};  

export function menuReply(intro: string): OutboundMessage[] {
  return [{ kind: "buttons", body: intro, buttons: MENU.kind === "buttons" ? MENU.buttons : [] }];
}

export function staticReplies(kind: "help" | "returns" | "payments" | "support" | "about" | "greeting" | "fallback"): OutboundMessage[] {
  const origin = getMessagingConfig().siteOrigin;
  const copy: Record<typeof kind, string> = {
    greeting: "Hello, this is DeeDyte. I can help you find products, check an order, or reach support.",
    help: `Customer options:\n/shop find products\n/orders recent purchases\n/track delivery status\n/returns refunds\n/payments how to pay\n/support talk to us\nYou can also visit ${origin}/contact.`,
    returns: `Returns and refunds are requested from your DeeDyte orders at ${origin}/activities/returns. Open the order, choose the item, and follow the return steps. Refunds go back through the original payment method after the vendor accepts the return.`,
    payments: `DeeDyte checkout uses Paystack. Pay on the site or in the app at ${origin}/checkouts. We never ask for your card PIN or password on WhatsApp.`,
    support: `For account help, message us from ${origin}/contact or reply /help for the command list.`,
    about: "DeeDyte is a marketplace where independent vendors sell to customers across Nigeria. You browse products, pay securely, and track delivery from your account.",
    fallback: "I can help with products, orders, delivery, payments, and returns. Try /shop, /orders, or /help.",
  };
  return [{ kind: "buttons", body: copy[kind], buttons: MENU.kind === "buttons" ? MENU.buttons : [] }];
}


const FAQ_FLOW_ID = "1031321023380128";

export function openFaqFlow(): OutboundMessage[] {
  const flowId = process.env.WHATSAPP_FAQ_FLOW_ID?.trim() || FAQ_FLOW_ID;
  return [{
    kind: "flow",
    body: "Explore DeeDyte: answers, the app, and support.",
    flowId,
    cta: "Explore DeeDyte",
    token: `faq-${Date.now()}`,
    action: "navigate",
    screen: "WELCOME_SCREEN",
  }];
}

export async function openShopFlow(
  identity: { phone: string; bsuid: string },
  screen: "WELCOME" | "SIGNUP",
  customerId: string | null,
): Promise<OutboundMessage[]> {
  const signupFlowId = process.env.WHATSAPP_SIGNUP_FLOW_ID?.trim() || "1542270517949931";
  const configuredShopFlowId = process.env.WHATSAPP_SHOP_FLOW_ID?.trim();
  const shopFlowId = configuredShopFlowId && configuredShopFlowId !== signupFlowId
    ? configuredShopFlowId
    : "29745510725068218";
  const flowId = screen === "SIGNUP" ? signupFlowId : shopFlowId;
  const media = process.env.WHATSAPP_SHOP_FLOW_IMAGE?.trim();
  const token = await rememberFlowSession(identity, screen, customerId);
  console.info(JSON.stringify({
    event: "whatsapp.flow_launch",
    flowId,
    action: "data_exchange",
    screen,
    hasPhone: Boolean(identity.phone),
    hasBsuid: Boolean(identity.bsuid),
    existingCustomer: Boolean(customerId),
  }));
  return [{
    kind: "flow",
    ...(media ? { media } : {}),
    body: screen === "SIGNUP" ? "Create your DeeDyte account to continue." : "Open your DeeDyte dashboard.",
    flowId,
    cta: screen === "SIGNUP" ? "Create Account" : "Start Shopping",
    token,
    action: "data_exchange",
  }];
}

function formatMoney(currency: string, amount: number): string {
  const formatted = amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const symbol = currency.trim().toUpperCase() === "NGN" ? "₦" : currency;
  return `${symbol}${formatted}`;
}

export type ProductHit = {
  id: number;
  name: string;
  price: number | null;
  currency: string;
  quantity: number;
  thumbnail_url: string | null;
  path: string;
};

export function productReplies(products: ProductHit[], origin: string): OutboundMessage[] {
  if (products.length === 0) {
    return [{
      kind: "text",
      body: `I couldn't find a matching product. Try another name, or browse ${origin}/explore.`,
    }];
  }
  const messages: OutboundMessage[] = [];
  messages.push({
    kind: "list",
    body: "Here are products on DeeDyte. Open one to see the price and buy it on the site.",
    button: "View products",
    rows: products.map((product) => ({
      id: `product:${product.id}`,
      title: product.name,
      description: [
        product.price == null ? "Price on site" : formatMoney(product.currency, product.price),
        product.quantity > 0 ? "In stock" : "Check availability",
      ].join(" · "),
    })),
  });
  // messages.push({
  //   kind: "text",
  //   body: products
  //     .map((product) => `${product.name}: ${origin}${product.path}`)
  //     .join("\n"),
  // });
  return messages;
}

export function flowSearchQuery(values: Record<string, unknown>): string {
  const preferred = ["query", "search", "product", "product_name", "item", "need", "category"];
  for (const key of preferred) {
    const value = values[key];
    if (typeof value === "string" && value.trim().length >= 2) return value.trim();
  }
  const texts = Object.entries(values)
    .flatMap(([key, value]) => {
      if (key === "flow_token" || typeof value !== "string") return [];
      const trimmed = value.trim();
      return trimmed.length >= 2 ? [trimmed] : [];
    })
    .sort((left, right) => right.length - left.length);
  return texts[0] ?? "";
}

export function productCarousel(products: ProductHit[], origin: string): OutboundMessage[] | null {
  const cards = products
    .filter((product) => product.thumbnail_url?.startsWith("https://"))
    .slice(0, 10)
    .map((product) => {
      const price = product.price == null ? "See price on site" : formatMoney(product.currency, product.price);
      return {
        body: `${product.name}\n${price}`.slice(0, 160),
        imageUrl: product.thumbnail_url as string,
        url: `${origin}${product.path}`,
        button: "View",
      };
    });
  if (cards.length < 2) return null;
  return [{
    kind: "carousel",
    body: "Products that match your request",
    cards,
  }];
}

export function confirmProductReply(product: ProductHit): OutboundMessage[] {
  const price = product.price == null ? "Price on site" : formatMoney(product.currency, product.price);
  return [{
    kind: "buttons",
    body: `Buy ${product.name} for ${price}?`,
    buttons: [
      { id: `confirm:${product.id}`, title: "Send" },
      { id: "cmd:shop", title: "Keep shopping" },
    ],
  }];
}

export function deliveryDetailsFlow(productId: string, phone: string): OutboundMessage[] {
  const flowId = process.env.META_DELIVERY_FLOW_ID?.trim() || process.env.WHATSAPP_DELIVERY_FLOW_ID?.trim();
  if (!flowId) {
    return [{ kind: "text", body: "Delivery details are not available on WhatsApp yet. Continue from the DeeDyte checkout page." }];
  }
  const screen = process.env.META_DELIVERY_FLOW_SCREEN?.trim() || "DELIVERY_SELECTION";
  const sessionId = openDeliverySession(productId, phone);
  return [{
    kind: "flow",
    body: "Please Select Delivery Method",
    flowId,
    cta: "Continue",
    token: sessionId,
    action: "navigate",
    screen,
    data: { product_id: productId, checkout_session_id: sessionId },
  }];
}

export function vendorShippingFeeFlow(details: {
  sessionId: string;
  productId: string;
  productName: string;
  productImage: string;
  quantity: string;
  unitPrice: string;
  address: string;
  addressLine2: string;
  addressLine3: string;
  city: string;
  state: string;
}): OutboundMessage {
  const flowId = process.env.WHATSAPP_VENDOR_FEE_FLOW_ID?.trim() || "1518949286811934";
  const screen = process.env.WHATSAPP_VENDOR_FEE_FLOW_SCREEN?.trim() || "SHIPPING_FEE";
  const text = (value: string, fallback: string) => value.trim() || fallback;
  const price = text(details.unitPrice, "0");
  const blankImage = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  return {
    kind: "flow",
    body: "A buyer wants to purchase your product and have it delivered to their location. Please enter the shipping fee for this order.",
    flowId,
    cta: "Set shipping fee",
    token: `fee-${details.sessionId}`,
    action: "navigate",
    screen,
    data: {
      order_id: details.sessionId,
      product_name: text(details.productName, "Product"),
      product_image: details.productImage.trim() || blankImage,
      quantity: text(details.quantity, "1"),
      unit_price: price,
      subtotal: price,
      address_line_1: text(details.address, "Address not provided"),
      address_line_2: text(details.addressLine2, "-"),
      address_line_3: text(details.addressLine3, "-"),
      city: text(details.city, "-"),
      state: text(details.state, "-"),
    },
  };
}

function checkoutButton(body: string, url: string, title = "Checkout Now"): OutboundMessage {
  return { kind: "cta", body, url, title };
}

export function pickupCheckoutReply(
  product: ProductHit,
  location: string,
  origin: string,
  selection: { quantity?: number; variantId?: string; inventoryId?: string; variantLabel?: string } = {},
): OutboundMessage[] {
  const price = product.price == null ? "the price on the product page" : formatMoney(product.currency, product.price);
  const quantity = Math.max(1, Math.trunc(Number(selection.quantity) || 1));
  const features = String(selection.variantLabel ?? "")
    .split(" · ")
    .map((part) => part.trim())
    .filter(Boolean);
  const extra = [
    quantity > 0 ? `qty=${encodeURIComponent(String(quantity))}` : "",
    selection.inventoryId ? `inventory=${encodeURIComponent(selection.inventoryId)}` : "",
    selection.variantId ? `variant=${encodeURIComponent(selection.variantId)}` : "",
  ].filter(Boolean).join("&");
  return [checkoutButton(
    [
      `Pick up ${product.name}`,
      ...features,
      price,
      location ? `Pickup: ${location}` : "",
      `Quantity: ${quantity}`,
      "We do not take payment on WhatsApp.",
    ].filter(Boolean).join("\n\n"),
    `${origin}/checkouts?choice=pickup&product=${product.id}${extra ? `&${extra}` : ""}`,
    "Continue to Checkout",
  )];
}

export function shippingRequestedReply(product: ProductHit): OutboundMessage[] {
  const price = product.price == null ? "The product price" : formatMoney(product.currency, product.price);
  return [{
    kind: "text",
    body: `Hold on. ${product.name} is ${price}. The vendor is setting the shipping fee, and your checkout button will arrive here when it is ready.`,
  }];
}

export function shippingCheckoutReply(
  product: ProductHit,
  shippingFee: number,
  total: number | null,
  origin: string,
  address?: {
    name?: string;
    street?: string;
    addressLine2?: string;
    addressLine3?: string;
    city?: string;
    state?: string;
  },
  selection: { quantity?: number; variantId?: string; inventoryId?: string; variantLabel?: string } = {},
): OutboundMessage[] {
  const quantity = Math.max(1, Math.trunc(Number(selection.quantity) || 1));
  const unit = product.price == null ? null : product.price;
  const price = unit == null ? "Price on site" : formatMoney(product.currency, unit * quantity);
  const fee = formatMoney(product.currency, shippingFee);
  const payable = total == null ? "the total on the checkout page" : formatMoney(product.currency, total);
  const features = String(selection.variantLabel ?? "")
    .split(" · ")
    .map((part) => part.trim())
    .filter(Boolean);
  const addressParam = address
    ? `&address=${encodeURIComponent(JSON.stringify({
        name: address.name || "",
        address_line_1: address.street || "",
        address_line_2: address.addressLine2 || "",
        address_line_3: address.addressLine3 || "",
        city: address.city || "",
        state: address.state || "",
      }))}`
    : "";
  const extra = [
    `qty=${encodeURIComponent(String(quantity))}`,
    selection.inventoryId ? `inventory=${encodeURIComponent(selection.inventoryId)}` : "",
    selection.variantId ? `variant=${encodeURIComponent(selection.variantId)}` : "",
  ].filter(Boolean).join("&");
  return [checkoutButton(
    [product.name, ...features, `Quantity: ${quantity}`, `Product: ${price}`, `Shipping: ${fee}`, `Total: ${payable}`].join("\n\n"),
    `${origin}/checkouts?choice=shipping&product=${product.id}&fee=${encodeURIComponent(String(shippingFee))}${addressParam}&${extra}`,
  )];
}

export function deliveryCheckoutReply(
  product: ProductHit,
  details: { recipientName: string; address: string; state: string; city: string },
  origin: string,
): OutboundMessage[] {
  const price = product.price == null ? "the price on the product page" : formatMoney(product.currency, product.price);
  return [checkoutButton(
    `Delivery for ${product.name} (${price}) will go to ${details.recipientName}, ${details.address}, ${details.city}, ${details.state}.`,
    `${origin}/checkouts?choice=shipping&product=${product.id}`,
  )];
}

export function productDetailReply(product: ProductHit, origin: string): OutboundMessage[] {
  const price = product.price == null ? "See price on the product page" : formatMoney(product.currency, product.price);
  const stock = product.quantity > 0 ? `${product.quantity} available` : "Check availability on the product page";
  const text = `${product.name}\n${price}\n${stock}\n${origin}${product.path}`;
  if (product.thumbnail_url?.startsWith("https://")) {
    return [{ kind: "image", link: product.thumbnail_url, caption: text.slice(0, 1024) }];
  }
  return [{ kind: "text", body: text }];
}

export type OrderHit = {
  id: number;
  fulfillmentStatus: string;
  paymentStatus: string;
  shippingMethod: string | null;
  trackingNumber: string | null;
  estimatedDelivery: string | null;
  total: number;
  currency: string;
};

export function orderReplies(orders: OrderHit[], origin: string, detailsUrl?: string): OutboundMessage[] {
  if (orders.length === 0) {
    return [{
      kind: "text",
      body: `No orders are linked to this account yet. Shop at ${origin}/explore.`,
    }];
  }
  const lines = orders.slice(0, 5).map((order) => {
    const delivery = [
      order.fulfillmentStatus,
      order.shippingMethod,
      order.trackingNumber ? `tracking ${order.trackingNumber}` : null,
      order.estimatedDelivery ? `ETA ${order.estimatedDelivery}` : null,
    ].filter(Boolean).join(" · ");
    return `#${order.id} · ${order.currency} ${order.total} · ${order.paymentStatus} · ${delivery}`;
  });
  return [{
    kind: "text",
    body: `Your recent orders:\n${lines.join("\n")}\nDetails: ${detailsUrl || `${origin}/activities/orders`}`,
  }];
}

export function identityReply(reason: "missing" | "ambiguous", origin: string): OutboundMessage[] {
  if (reason === "ambiguous") {
    return [{
      kind: "text",
      body: "This WhatsApp number matches more than one DeeDyte account, so order details stay hidden. Sign in on the account you used to buy and contact support from there.",
    }];
  }
  return [{
    kind: "text",
    body: `This WhatsApp number is not linked to one DeeDyte account. Add it as your profile phone at ${origin}/user-profile, then ask again.`,
  }];
}

export function flowReceivedReply(flowToken: string | null): OutboundMessage[] {
  const topic = flowToken?.startsWith("shipping")
    ? "shipping details"
    : flowToken?.startsWith("address")
      ? "delivery address"
      : flowToken?.startsWith("delivery")
        ? "delivery selection"
        : "response";
  return [{
    kind: "text",
    body: `We received your ${topic}. If something still needs a payment or confirmation, finish it in the DeeDyte app.`,
  }];
}

export function mediaReply(): OutboundMessage[] {
  return [{
    kind: "text",
    body: "I can read text, buttons, and forms. Send /shop, /orders, or /help.",
  }];
}
