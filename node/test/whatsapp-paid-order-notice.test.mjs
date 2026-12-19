import test from "node:test";
import assert from "node:assert/strict";
import { sendWhatsAppMessage } from "../dist/whatsapp/client.js";
import {
  displayWhatsAppNumber,
  formatPaidAmount,
  formatPaidOrderAddress,
  isPaidOrderPickup,
  paidOrderDeliveryMethod,
  paidOrderNoticeBody,
  paidOrderNoticeMessage,
  publicNoticeName,
  shopLocationLabel,
  vendorOrderViewUrl,
  whatsappSendAddress,
} from "../dist/whatsapp/paidOrderNotice.js";
import { safeMagicRedirect } from "../dist/services/whatsappMagicLink.js";

const shippingDetails = {
  orderId: 284,
  buyerName: "Akpulu Fabian",
  buyerPhone: "+2348058704246",
  shopName: "Ada Stores",
  shopLocation: "Awka, Anambra",
  shopPhone: "+2348012345678",
  deliveryMethod: "Shipping",
  shippingAddress: "12 Market Road, Awka, Anambra",
  amountPaid: 15500,
  currency: "NGN",
  paidAt: "19 Dec 2026, 4:15 pm",
  thumbnailUrl: "https://cdn.example.com/item.jpg",
};

const pickupDetails = {
  ...shippingDetails,
  deliveryMethod: "Pickup from vendor location",
};

test("paid order notices use names and full WhatsApp numbers", () => {
  const vendor = paidOrderNoticeBody(shippingDetails, "vendor");
  assert.match(vendor, /An order was paid for and here are the details/);
  assert.match(vendor, /customer: Akpulu Fabian/);
  assert.match(vendor, /phone: \+2348058704246/);
  assert.match(vendor, /delivery-method: Shipping/);
  assert.match(vendor, /shipping address: 12 Market Road, Awka, Anambra/);
  assert.match(vendor, /amount paid: ₦15,500.00/);
  assert.match(vendor, /payment made at: 19 Dec 2026, 4:15 pm/);
  assert.doesNotMatch(vendor, /@/);
  assert.doesNotMatch(vendor, /^user:/m);

  const buyer = paidOrderNoticeBody(shippingDetails, "buyer");
  assert.match(buyer, /You paid for an order and here are the details/);
  assert.match(buyer, /shop name: Ada Stores/);
  assert.match(buyer, /shop location: Awka, Anambra/);
  assert.match(buyer, /phone: \+2348012345678/);
  assert.match(buyer, /shipping address: 12 Market Road, Awka, Anambra/);
});

test("pickup notices omit the shipping address", () => {
  const vendor = paidOrderNoticeBody(pickupDetails, "vendor");
  const buyer = paidOrderNoticeBody(pickupDetails, "buyer");
  assert.match(vendor, /delivery-method: Pickup from vendor location/);
  assert.match(buyer, /delivery-method: Pickup from vendor location/);
  assert.doesNotMatch(vendor, /shipping address:/);
  assert.doesNotMatch(buyer, /shipping address:/);
});

test("paid order notice attaches the first item thumbnail and a view link", () => {
  const message = paidOrderNoticeMessage(
    shippingDetails,
    "buyer",
    "https://www.deedyte.com/activities/orders?t=abc",
  );
  assert.equal(message.kind, "cta");
  assert.equal(message.title, "View order");
  assert.equal(message.url, "https://www.deedyte.com/activities/orders?t=abc");
  assert.equal(message.imageUrl, "https://cdn.example.com/item.jpg");
});

test("vendor paid-order view links open the vendor order page in the browser", () => {
  assert.equal(vendorOrderViewUrl(284), "https://www.deedyte.com/entrepreneur/orders/284");
  assert.equal(
    safeMagicRedirect("/entrepreneur/orders/284", "entrepreneur"),
    "/entrepreneur/orders/284",
  );
});

test("notice names skip hidden emails and keep WhatsApp profile names", () => {
  assert.equal(publicNoticeName("Akpulu Fabian", "Hidden", "Name", "Customer"), "Akpulu Fabian");
  assert.equal(publicNoticeName("", "Akpulu", "Fabian", "Customer"), "Akpulu Fabian");
  assert.equal(publicNoticeName("", "phone.8058704246@deedyte.com", "", "Customer"), "Customer");
  assert.equal(publicNoticeName("buyer@example.com", "Akpulu", "Fabian", "Customer"), "Akpulu Fabian");
});

test("phone helpers keep the WhatsApp number visible and sendable", () => {
  assert.equal(displayWhatsAppNumber("08058704246"), "+2348058704246");
  assert.equal(whatsappSendAddress("+2348058704246"), "2348058704246");
  assert.equal(formatPaidAmount(2500), "₦2,500.00");
  assert.equal(isPaidOrderPickup({ fulfillment: "pickup" }, "delivery"), true);
  assert.equal(isPaidOrderPickup("{}", "customer_pickup"), true);
  assert.equal(isPaidOrderPickup({ street_address: "12 Market Road" }, "delivery"), false);
  assert.equal(paidOrderDeliveryMethod(true), "Pickup from vendor location");
  assert.equal(paidOrderDeliveryMethod(false), "Shipping");
  assert.equal(
    formatPaidOrderAddress({
      street_address: "12 Market Road",
      city: "Awka",
      state: "Anambra",
    }),
    "12 Market Road, Awka, Anambra",
  );
  assert.equal(shopLocationLabel({ city: "Awka", state: "Anambra" }), "Awka, Anambra");
});

test("cta messages can carry an image header", async () => {
  let payload;
  await sendWhatsAppMessage(
    "2348058704246",
    {
      kind: "cta",
      body: "You paid for an order.",
      url: "https://www.deedyte.com/activities/orders?t=abc",
      title: "View order",
      imageUrl: "https://cdn.example.com/item.jpg",
    },
    {
      accessToken: "test-token",
      phoneNumberId: "123",
      wabaId: "",
      appSecret: "secret",
      verifyToken: "verify-me",
      apiVersion: "v23.0",
      siteOrigin: "https://www.deedyte.com",
    },
    async (_url, init) => {
      payload = JSON.parse(String(init.body));
      return {
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ id: "wamid.notice" }] }),
      };
    },
  );
  assert.equal(payload.interactive.header.type, "image");
  assert.equal(payload.interactive.header.image.link, "https://cdn.example.com/item.jpg");
  assert.equal(payload.interactive.action.parameters.display_text, "View order");
});
