/**
 * Vendor order fulfilment on the site, matching the mobile app vendor role
 * (`deedyte/src/pages/OrderDetail.js` and `OrderAction.js`).
 *
 * @module lib/vendorOrderFlow
 */

import { parseEventMeta, STATUS_THEME, DEFAULT_STATUS_THEME } from "./orderDetailUi";

export const FULFILLMENT_TIMEFRAME_OPTIONS = [
  { label: "Within 24 hours (today)", value: "24_hrs" },
  { label: "Within 48 hours (tomorrow)", value: "48_hrs" },
  { label: "Within 72 hours (3 days)", value: "72_hrs" },
  { label: "Within 96 hours (4 days)", value: "96_hrs" },
  { label: "Within 120 hours (5 days)", value: "120_hrs" },
  { label: "Within 144 hours (6 days)", value: "144_hrs" },
  { label: "Within 168 hours (7 days)", value: "168_hrs" },
];

export const SHIPPING_METHOD_OPTIONS = [
  { label: "Third-party logistics partner", value: "third_party_logistics" },
  { label: "Dispatch rider", value: "dispatch_rider" },
  { label: "Courier service", value: "courier_service" },
  { label: "Bus transport / waybill", value: "bus_waybill" },
  { label: "Self delivery", value: "self_delivery" },
];

export const FINAL_DELIVERY_HANDLER_OPTIONS = [
  { label: "Third-party logistics", value: "third_party_logistics" },
  { label: "Dispatch rider", value: "dispatch_rider" },
  { label: "Courier service", value: "courier_service" },
  { label: "Bus transport / waybill", value: "bus_waybill" },
  { label: "My team / Me", value: "vendor_team" },
  { label: "Customer pickup (at hub)", value: "customer_pickup_hub" },
];

const STOPPED = new Set(["order_cancelled", "order_rejected", "cancelled", "canceled", "rejected"]);

export function vendorStatusKey(raw) {
  const key = String(raw ?? "").trim().toLowerCase();
  if (key === "cancelled" || key === "canceled") return "order_cancelled";
  if (key === "rejected") return "order_rejected";
  if (key === "confirmed") return "order_confirmed";
  if (key === "accepted") return "order_accepted";
  if (key === "processing") return "order_processing";
  if (key === "shipped") return "order_shipping";
  if (key === "delivered") return "order_delivered";
  if (key === "completed") return "order_completed";
  return key;
}

export function vendorStatusTheme(raw) {
  return STATUS_THEME[vendorStatusKey(raw)] || DEFAULT_STATUS_THEME;
}

export function isVendorOrderStopped(raw) {
  return STOPPED.has(String(raw ?? "").trim().toLowerCase()) || STOPPED.has(vendorStatusKey(raw));
}

export function shippingUsesTrackingId(method) {
  const key = String(method ?? "").trim();
  return key !== "" && key !== "self_delivery" && key !== "customer_pickup";
}

export function optionLabel(options, value) {
  return options.find((option) => option.value === value)?.label ?? null;
}

export function phoneDigits(raw) {
  return String(raw ?? "").replace(/\D/g, "");
}

export function isValidTrackingPhone(raw) {
  const digits = phoneDigits(raw);
  return digits.length === 11 && digits.startsWith("0");
}

function addressLooksLikePickup(raw) {
  if (raw == null) return false;
  let data = raw;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return false;
    if (text.toLowerCase().includes("pickup")) return true;
    try {
      data = JSON.parse(text);
    } catch {
      return false;
    }
  }
  if (!data || typeof data !== "object") return false;
  const fulfillment = String(data.fulfillment ?? data.method ?? "").trim().toLowerCase();
  return fulfillment === "pickup" || String(data.label ?? "").toLowerCase().includes("pickup");
}

export function isVendorPickupOrder(order, events = []) {
  if (!order) return false;
  if (order.is_pickup === true || order.buyer_fulfillment === "pickup") return true;
  if (String(order.shipping_method ?? order.delivery ?? "").trim() === "customer_pickup") return true;
  if (addressLooksLikePickup(order.shipping_address)) return true;
  const paid = (Array.isArray(events) ? events : []).find(
    (row) => String(row?.stage ?? "").toLowerCase() === "payment_received",
  );
  const meta = parseEventMeta(paid?.meta);
  const feeStatus = String(meta.shipping_fee_status ?? "").trim().toLowerCase();
  const fee = Number(order.shipping_fee);
  const estimated = Number(meta.estimated_shipping_fee);
  if (feeStatus === "set" && Number.isFinite(fee) && fee === 0) return true;
  if (feeStatus === "set" && Number.isFinite(estimated) && estimated === 0) return true;
  return false;
}

export function vendorActionLabel(statusKey, isPickup) {
  switch (vendorStatusKey(statusKey)) {
    case "order_accepted":
      return "Start processing";
    case "order_processing":
      return isPickup ? "Mark ready for pickup" : "Start shipping";
    case "order_shipping":
      return isPickup ? "Confirm customer collected" : "Ready for pickup";
    case "order_out_for_delivery":
      return isPickup ? "Confirm customer collected" : "Confirm delivery";
    case "order_confirmed":
      return "Payment pending";
    case "order_completed":
      return "Completed";
    case "order_cancelled":
      return "Order cancelled";
    case "order_rejected":
      return "Order rejected";
    case "order_delivered":
      return "Awaiting review";
    case "payment_received":
      return "Start processing";
    default:
      return "Awaiting review";
  }
}

export function vendorActionKind(statusKey, isPickup) {
  const status = vendorStatusKey(statusKey);
  if (status === "payment_received" || status === "order_accepted") return "processing";
  if (status === "order_processing") return "shipping";
  if (status === "order_shipping") return isPickup ? "delivered" : "out_for_delivery";
  if (status === "order_out_for_delivery") return "delivered";
  return "info";
}

export function vendorTurnHint(statusKey, isPickup) {
  const status = vendorStatusKey(statusKey);
  if (status === "order_cancelled" || status === "order_rejected") {
    return "This order is closed. The button below does not need an action.";
  }
  if (status === "order_disputed") return "A dispute is open on this order.";
  if (status === "payment_received") {
    return "This order was already priced and paid. Press the button below to start processing.";
  }
  if (["order_accepted", "order_processing", "order_shipping", "order_out_for_delivery"].includes(status)) {
    return "Your turn. Press the button below to move this order to the next step.";
  }
  if (status === "order_delivered" || status === "order_confirmed") {
    return "Waiting on the buyer. You will be notified when it is your turn.";
  }
  if (status === "order_completed") return "This order is complete. Funds have been released to the vendor.";
  return isPickup
    ? "Waiting on the buyer. You will be notified when it is your turn."
    : "Waiting on the buyer. You will be notified when it is your turn.";
}

export function mapShippingMethodToFinalHandler(method) {
  const key = String(method ?? "").trim();
  if (!key) return "";
  if (key === "self_delivery") return "vendor_team";
  if (FINAL_DELIVERY_HANDLER_OPTIONS.some((option) => option.value === key)) return key;
  return "";
}
