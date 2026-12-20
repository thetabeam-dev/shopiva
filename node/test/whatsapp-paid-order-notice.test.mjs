import test from "node:test";
import assert from "node:assert/strict";
import { sendWhatsAppMessage, uploadWhatsAppImage } from "../dist/whatsapp/client.js";
import {
  displayWhatsAppNumber,
  firstOrderItemImageUrl,
  formatPaidAmount,
  formatPaidOrderAddress,
  isPaidOrderPickup,
  paidOrderDeliveryMethod,
  paidOrderNoticeBody,
  paidOrderNoticeImageUrl,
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

test("paid order notices keep both parties anonymous", () => {
  const vendor = paidOrderNoticeBody(shippingDetails, "vendor");
  assert.match(vendor, /An order was paid for and here are the details/);
  assert.match(vendor, /Customer: Akpulu Fabian/);
  assert.match(vendor, /Delivery-method: Shipping/);
  assert.match(vendor, /Shipping address: 12 Market Road, Awka, Anambra/);
  assert.match(vendor, /Amount paid: ₦15,500.00/);
  assert.match(vendor, /Payment made at: 19 Dec 2026, 4:15 pm/);
  assert.match(vendor, /To protect users and prevent fraudulent activities, all personal contact details are kept confidential\. Please continue all communications through the DeeDyte app to ensure a secure and trusted transaction experience\./);
  assert.match(vendor, /Contact the Customer From The DeeDyte App:/);
  assert.match(vendor, /App Store: https:\/\/apps\.apple\.com\/app\/id6792328397/);
  assert.match(vendor, /Play Store: https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.thetabeam\.shopiva/);
  assert.doesNotMatch(vendor, /WhatsApp:/);
  assert.doesNotMatch(vendor, /\+234/);
  assert.doesNotMatch(vendor, /@/);
  assert.doesNotMatch(vendor, /^user:/m);
  assert.ok(vendor.length <= 1024);

  const buyer = paidOrderNoticeBody(shippingDetails, "buyer");
  assert.match(buyer, /You paid for an order and here are the details/);
  assert.match(buyer, /Shop name: Ada Stores/);
  assert.match(buyer, /Shop location: Awka, Anambra/);
  assert.match(buyer, /Shipping address: 12 Market Road, Awka, Anambra/);
  assert.match(buyer, /To protect users and prevent fraudulent activities, all personal contact details are kept confidential\. Please continue all communications through the DeeDyte app to ensure a secure and trusted transaction experience\./);
  assert.match(buyer, /Contact the Vendor From The DeeDyte App:/);
  assert.match(buyer, /App Store: https:\/\/apps\.apple\.com\/app\/id6792328397/);
  assert.match(buyer, /Play Store: https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.thetabeam\.shopiva/);
  assert.doesNotMatch(buyer, /WhatsApp:/);
  assert.doesNotMatch(buyer, /\+234/);
  assert.ok(buyer.length <= 1024);
});

test("pickup notices omit the shipping address", () => {
  const vendor = paidOrderNoticeBody(pickupDetails, "vendor");
  const buyer = paidOrderNoticeBody(pickupDetails, "buyer");
  assert.match(vendor, /Delivery-method: Pickup from vendor location/);
  assert.match(buyer, /Delivery-method: Pickup from vendor location/);
  assert.doesNotMatch(vendor, /Shipping address:/);
  assert.doesNotMatch(buyer, /Shipping address:/);
});

test("paid order notice attaches the first item thumbnail and a view link", () => {
  const buyer = paidOrderNoticeMessage(
    shippingDetails,
    "buyer",
    "https://www.deedyte.com/auth/whatsapp/order?t=abc",
  );
  const vendor = paidOrderNoticeMessage(
    shippingDetails,
    "vendor",
    "https://www.deedyte.com/auth/whatsapp/order?t=vendor",
  );
  assert.equal(buyer.kind, "cta");
  assert.equal(buyer.title, "View Full Order");
  assert.equal(buyer.url, "https://www.deedyte.com/auth/whatsapp/order?t=abc");
  assert.equal(buyer.imageUrl, "https://cdn.example.com/item.jpg");
  assert.equal(vendor.imageUrl, "https://cdn.example.com/item.jpg");
  assert.equal(
    paidOrderNoticeImageUrl("", ["https://cdn.example.com/fallback.jpg"]),
    "https://cdn.example.com/fallback.jpg",
  );
  assert.equal(
    firstOrderItemImageUrl([
      { thumbnail_url: "", images: ["https://cdn.example.com/first.jpg"] },
      { thumbnail_url: "https://cdn.example.com/second.jpg", images: [] },
    ]),
    "https://cdn.example.com/first.jpg",
  );
  const withoutMedia = paidOrderNoticeMessage(
    { ...shippingDetails, thumbnailUrl: "" },
    "buyer",
    "https://www.deedyte.com/x",
  );
  assert.equal(withoutMedia.kind, "cta");
  assert.equal(withoutMedia.imageUrl, undefined);
  assert.equal(withoutMedia.title, "View Full Order");
  assert.match(withoutMedia.body, /You paid for an order/);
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
      title: "View Full Order",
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
  assert.equal(payload.interactive.action.parameters.display_text, "View Full Order");
});

test("cta messages can carry an uploaded image header", async () => {
  let payload;
  await sendWhatsAppMessage(
    "2348058704246",
    {
      kind: "cta",
      body: "You paid for an order.",
      url: "https://www.deedyte.com/activities/orders?t=abc",
      title: "View Full Order",
      imageUrl: "https://cdn.example.com/item.jpg",
      imageId: "media-123",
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
  assert.equal(payload.interactive.header.image.id, "media-123");
});

test("product thumbnails upload to WhatsApp as jpeg media", async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00]);
  const id = await uploadWhatsAppImage(
    "https://cdn.example.com/item.jpg",
    {
      accessToken: "test-token",
      phoneNumberId: "123",
      wabaId: "",
      appSecret: "secret",
      verifyToken: "verify-me",
      apiVersion: "v23.0",
      siteOrigin: "https://www.deedyte.com",
    },
    async (url) => {
      if (String(url).includes("/media")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: "media-123" }),
        };
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => jpeg,
      };
    },
  );
  assert.equal(id, "media-123");
});
