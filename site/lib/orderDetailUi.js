/**
 * Order Detail UI Helpers
 *
 * Presentation rules for the buyer order detail, ported from the mobile app's
 * order detail screen (`deedyte/src/pages/OrderDetail.js` and `utils/statusTheme.js`)
 * so the website shows the same statuses, colours, progress steps and wording.
 *
 * @module lib/orderDetailUi
 */

// ============================================================================
// CONSTANTS
// ============================================================================

/** Pill colours per payment status */
export const PAY_THEME = {
  paid: { bg: "#ECFDF5", dot: "#059669", text: "#065F46", label: "Paid" },
  unpaid: { bg: "#FEFCE8", dot: "#CA8A04", text: "#854D0E", label: "Unpaid" },
  refunded: { bg: "#EEF2FF", dot: "#6366F1", text: "#3730A3", label: "Refunded" },
  cancelled: { bg: "#F3F4F6", dot: "#6B7280", text: "#374151", label: "Cancelled" },
};

/** Colours + labels per `fulfillment_status` */
export const STATUS_THEME = {
  unpaid: { bg: "#FEFCE8", dot: "#CA8A04", text: "#854D0E", label: "Unpaid" },
  payment_received: { bg: "#ECFDF5", dot: "#059669", text: "#065F46", label: "Payment received" },
  order_accepted: { bg: "#FEFCE8", dot: "#CA8A04", text: "#854D0E", label: "Accepted" },
  order_processing: { bg: "#FFF7ED", dot: "#EA580C", text: "#9A3412", label: "Processing" },
  order_shipping: { bg: "#EFF6FF", dot: "#2563EB", text: "#1D4ED8", label: "Shipping" },
  order_out_for_delivery: { bg: "#E0F2FE", dot: "#0284C7", text: "#075985", label: "Out for delivery" },
  order_delivered: { bg: "#F0FDF4", dot: "#22C55E", text: "#166534", label: "Delivered" },
  order_confirmed: { bg: "#ECFEFF", dot: "#0891B2", text: "#155E75", label: "Confirmed" },
  order_completed: { bg: "#ECFDF5", dot: "#059669", text: "#065F46", label: "Completed" },
  order_disputed: { bg: "#FEF2F2", dot: "#DC2626", text: "#991B1B", label: "Disputed" },
  order_cancelled: { bg: "#F3F4F6", dot: "#6B7280", text: "#374151", label: "Cancelled" },
  order_rejected: { bg: "#FFF1F2", dot: "#E11D48", text: "#9F1239", label: "Rejected" },
};

/** Fallback when the status is not one of {@link STATUS_THEME} */
export const DEFAULT_STATUS_THEME = { bg: "#EEF2FF", dot: "#00926e", text: "#111111", label: "Processing" };

/** Escrow pill colours + captions */
export const ESCROW_STATUS_THEME = {
  held: {
    bg: "#FEFCE8",
    dot: "#CA8A04",
    text: "#854D0E",
    label: "Held",
    caption: "Funds are held in escrow until delivery is completed or the order is otherwise resolved.",
  },
  locked: {
    bg: "#FEF2F2",
    dot: "#DC2626",
    text: "#991B1B",
    label: "Locked",
    caption: "Escrow has been locked due to dispute.",
  },
  released: {
    bg: "#ECFDF5",
    dot: "#059669",
    text: "#065F46",
    label: "Released",
    caption: "Escrow has been released to the seller.",
  },
  refunded: {
    bg: "#EEF2FF",
    dot: "#6366F1",
    text: "#3730A3",
    label: "Refunded",
    caption: "Funds have been refunded from escrow to the buyer.",
  },
};

/** Label for the escrow amount row per escrow status */
const ESCROW_AMOUNT_LABELS = {
  released: "Amount released",
  refunded: "Amount refunded",
  held: "Amount held",
};

/** Estimated delivery windows the vendor can pick */
const FULFILLMENT_TIMEFRAME_LABELS = {
  "24_hrs": "Within 24 hours (today)",
  "48_hrs": "Within 48 hours (tomorrow)",
  "72_hrs": "Within 72 hours (3 days)",
  "96_hrs": "Within 96 hours (4 days)",
  "120_hrs": "Within 120 hours (5 days)",
  "144_hrs": "Within 144 hours (6 days)",
  "168_hrs": "Within 168 hours (7 days)",
};

/** Progress steps, identical to the app. `icon` keys are resolved by the progress component. */
export const ORDER_PROGRESS_STEPS = [
  { label: "Pending", icon: "time", statuses: ["unpaid", "payment_received"] },
  { label: "Accepted", icon: "checkmarkDone", statuses: ["order_accepted"] },
  { label: "Processing", icon: "cube", statuses: ["order_processing"] },
  { label: "Shipping", icon: "boat", statuses: ["order_shipping"] },
  { label: "Out For PickUp", icon: "car", statuses: ["order_out_for_delivery"] },
  { label: "Delivered", icon: "bagCheck", statuses: ["order_delivered"] },
  { label: "Confirmed", icon: "shieldCheckmark", statuses: ["order_confirmed"] },
  { label: "Completed", icon: "wallet", statuses: ["order_completed"] },
];

/** Pickup orders skip Shipping; shipping + out-for-delivery share one pickup step */
const PICKUP_PROGRESS_STEPS = [
  ORDER_PROGRESS_STEPS[0],
  ORDER_PROGRESS_STEPS[1],
  ORDER_PROGRESS_STEPS[2],
  { label: "Ready for Pickup", icon: "storefront", statuses: ["order_shipping", "order_out_for_delivery"] },
  ORDER_PROGRESS_STEPS[5],
  ORDER_PROGRESS_STEPS[6],
  ORDER_PROGRESS_STEPS[7],
];

/** Statuses where the order left the usual flow */
const STOPPED_STATUSES = new Set(["order_cancelled", "order_rejected", "order_disputed"]);

/** Colours + labels per return `status` (`deedyte/src/utils/statusTheme.js`) */
export const RETURN_STATUS_THEME = {
  return_initiated: { bg: "#FEFCE8", dot: "#CA8A04", text: "#854D0E", label: "Initiated" },
  return_accepted: { bg: "#FEF3C7", dot: "#D97706", text: "#92400E", label: "Accepted" },
  return_processing: { bg: "#FFF7ED", dot: "#EA580C", text: "#9A3412", label: "Processing" },
  return_shipping: { bg: "#EFF6FF", dot: "#2563EB", text: "#1D4ED8", label: "Shipping" },
  return_out_for_delivery: { bg: "#E0F2FE", dot: "#0284C7", text: "#075985", label: "Out for delivery" },
  return_delivered: { bg: "#F0FDF4", dot: "#22C55E", text: "#166534", label: "Delivered" },
  return_confirmed: { bg: "#ECFEFF", dot: "#0891B2", text: "#155E75", label: "Confirmed" },
  return_cancellation: { bg: "#F3F4F6", dot: "#6B7280", text: "#374151", label: "Cancelled" },
  return_cancelled: { bg: "#F3F4F6", dot: "#6B7280", text: "#374151", label: "Cancelled" },
};

/** Return progress steps, identical to the app's return screen */
export const RETURN_PROGRESS_STEPS = [
  { label: "Pending", icon: "time", statuses: ["return_initiated"] },
  { label: "Accepted", icon: "checkmarkDone", statuses: ["return_accepted"] },
  { label: "Processing", icon: "cube", statuses: ["return_processing"] },
  { label: "Shipping", icon: "boat", statuses: ["return_shipping"] },
  { label: "Out For PickUp", icon: "car", statuses: ["return_out_for_delivery"] },
  { label: "Delivered", icon: "bagCheck", statuses: ["return_delivered"] },
  { label: "Confirmed", icon: "shieldCheckmark", statuses: ["return_confirmed"] },
];

/** Return statuses where the return was called off */
const STOPPED_RETURN_STATUSES = new Set(["return_cancelled", "return_cancellation"]);

/** Dispute statuses: pill colours and the label the app shows */
export const DISPUTE_STATUS_THEME = {
  open: { bg: "#FFF3E0", text: "#C45C00", label: "Opened" },
  escalated: { bg: "#E3F2FD", text: "#1565C0", label: "Escalated" },
  under_review: { bg: "#E3F2FD", text: "#1565C0", label: "Under review" },
  resolved: { bg: "#E8F5E9", text: "#2E7D32", label: "Resolved" },
};

/** Support line the app dials for escalated disputes */
export const SUPPORT_PHONE = "9047263572";

// ============================================================================
// HELPERS
// ============================================================================

/**
 * @param {unknown} meta - Event `meta` (object or JSON string)
 * @returns {Record<string, any>}
 */
export function parseEventMeta(meta) {
  if (meta && typeof meta === "object") return meta;
  if (typeof meta === "string") {
    try {
      const parsed = JSON.parse(meta);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * @param {unknown} name
 * @returns {string} Up to two initials, or "—"
 */
export function initialsOf(name) {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "—";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** @param {unknown} value */
function capitalizeWords(value) {
  return String(value ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * @param {unknown} raw - Address object or JSON string
 * @returns {Record<string, string> | null}
 */
export function parseShippingAddress(raw) {
  if (raw && typeof raw === "object") return raw;
  const text = String(raw ?? "").trim();
  if (!text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Readable delivery line (same rules as the app). Legacy plain-text addresses stay as written.
 * @param {unknown} raw
 * @param {string} [emptyLabel]
 * @returns {string}
 */
export function formatShippingAddress(raw, emptyLabel = "Not available") {
  const parsed = parseShippingAddress(raw);
  if (!parsed) {
    const text = String(raw ?? "").trim();
    return text ? capitalizeWords(text) : emptyLabel;
  }
  const parts = [
    parsed.street_address ?? parsed.street,
    parsed.area_1 ?? parsed.area1,
    parsed.area_2 ?? parsed.area2,
    parsed.city,
    parsed.state,
    parsed.zipcode ?? parsed.zip_code ?? parsed.zip,
  ]
    .map((part) => capitalizeWords(part))
    .filter(Boolean);
  return parts.join(", ") || emptyLabel;
}

/**
 * @param {unknown} key - `estimated_delivery_date` value, e.g. "48_hrs"
 * @returns {string}
 */
export function describeDeliveryWindow(key) {
  const value = String(key ?? "").trim();
  if (!value) return "Not available";
  return FULFILLMENT_TIMEFRAME_LABELS[value] || value.split("_").join(" ");
}

/**
 * Which pill the escrow section shows
 * @param {unknown} escrowStatus - Raw `escrow_status`
 * @param {string} amountText - Formatted amount
 * @returns {{ theme: object, amountLabel: string }}
 */
export function describeEscrow(escrowStatus, amountText) {
  const key = String(escrowStatus ?? "held").trim().toLowerCase();
  const known = ESCROW_STATUS_THEME[key];
  const theme = known || {
    ...ESCROW_STATUS_THEME.held,
    label: escrowStatus != null && String(escrowStatus).trim() ? String(escrowStatus).trim().replace(/_/g, " ") : "—",
    caption: "Escrow status for this order.",
  };
  return { theme, amountLabel: ESCROW_AMOUNT_LABELS[key] || "Escrow amount", amountText };
}

/**
 * @param {boolean} isPickup
 * @returns {typeof ORDER_PROGRESS_STEPS}
 */
export function getOrderProgressSteps(isPickup) {
  return isPickup ? PICKUP_PROGRESS_STEPS : ORDER_PROGRESS_STEPS;
}

/**
 * Where the order is in the progress steps
 * @param {string} statusKey - Raw `fulfillment_status`
 * @param {boolean} isPickup
 * @returns {{ steps: typeof ORDER_PROGRESS_STEPS, current: number, stopped: boolean }}
 */
export function describeOrderProgress(statusKey, isPickup) {
  const key = String(statusKey ?? "").toLowerCase();
  const steps = getOrderProgressSteps(isPickup);
  return {
    steps,
    current: steps.findIndex((step) => step.statuses.includes(key)),
    stopped: STOPPED_STATUSES.has(key),
  };
}

/**
 * Where the return is in the return progress steps
 * @param {string} statusKey - Raw return `status`
 * @returns {{ steps: typeof RETURN_PROGRESS_STEPS, current: number, stopped: boolean }}
 */
export function describeReturnProgress(statusKey) {
  const key = String(statusKey ?? "").toLowerCase();
  return {
    steps: RETURN_PROGRESS_STEPS,
    current: RETURN_PROGRESS_STEPS.findIndex((step) => step.statuses.includes(key)),
    stopped: STOPPED_RETURN_STATUSES.has(key),
  };
}

/**
 * Theme for a return status; unknown statuses fall back the way the app's list does
 * @param {unknown} raw
 * @returns {{ bg: string, dot: string, text: string, label: string }}
 */
export function returnThemeFor(raw) {
  const key = String(raw ?? "").toLowerCase().trim();
  if (RETURN_STATUS_THEME[key]) return RETURN_STATUS_THEME[key];
  if (key.includes("cancel")) return RETURN_STATUS_THEME.return_cancelled;
  if (key.includes("confirm")) return RETURN_STATUS_THEME.return_confirmed;
  if (key.includes("out_for") || key.includes("out-for")) return RETURN_STATUS_THEME.return_out_for_delivery;
  if (key.includes("deliver")) return RETURN_STATUS_THEME.return_delivered;
  if (key.includes("ship")) return RETURN_STATUS_THEME.return_shipping;
  if (key.includes("process")) return RETURN_STATUS_THEME.return_processing;
  if (key.includes("accept")) return RETURN_STATUS_THEME.return_accepted;
  return RETURN_STATUS_THEME.return_initiated;
}

/**
 * Theme for a dispute status
 * @param {unknown} raw
 * @returns {{ bg: string, text: string, label: string }}
 */
export function disputeThemeFor(raw) {
  const key = String(raw ?? "open").toLowerCase().trim();
  return DISPUTE_STATUS_THEME[key] || { ...DISPUTE_STATUS_THEME.open, label: key.replace(/_/g, " ") };
}

/**
 * The one-line "what happens next" tip for the buyer's return
 * @param {string} statusKey - Raw return `status`
 * @returns {string}
 */
export function returnTurnHint(statusKey) {
  switch (String(statusKey ?? "").toLowerCase()) {
    case "return_initiated":
      return "Waiting on the shop to accept your return request.";
    case "return_accepted":
      return "The shop accepted your return and will start processing it.";
    case "return_processing":
      return "Your return is being processed. Shipping comes next.";
    case "return_shipping":
      return "Your return is on its way back to the shop.";
    case "return_out_for_delivery":
      return "Your return is out for delivery to the shop.";
    case "return_delivered":
      return "The shop received your return and is reviewing it.";
    case "return_confirmed":
      return "The shop confirmed your return. Your refund is pending.";
    case "return_cancelled":
    case "return_cancellation":
      return "This return is closed. No further action is needed.";
    default:
      return "Waiting on the shop. You will be notified when it is your turn.";
  }
}

/**
 * The one-line "what happens next" tip for the buyer
 * @param {string} statusKey - Raw `fulfillment_status`
 * @param {boolean} awaitingBuyerPayment
 * @returns {string}
 */
export function buyerTurnHint(statusKey, awaitingBuyerPayment) {
  const status = String(statusKey ?? "").toLowerCase();
  if (status === "order_cancelled" || status === "order_rejected") {
    return "This order is closed. No further action is needed.";
  }
  if (status === "order_disputed") return "A dispute is open on this order.";
  if (awaitingBuyerPayment) return "Your turn. Pay for this order in the DeeDyte app.";
  if (status === "order_delivered") return "Your turn. Confirm in the DeeDyte app that you received this order.";
  if (status === "unpaid") return "Waiting on the shop to set the shipping fee before you can pay.";
  if (status === "order_confirmed") {
    return "Happy with your order? Release the funds to the vendor, or they will be released automatically when the countdown ends.";
  }
  if (status === "order_completed") return "This order is complete. Funds have been released to the vendor.";
  return "Waiting on the shop. You will be notified when it is your turn.";
}

/**
 * Label of the buyer's bottom action button (same wording as the mobile app)
 * @param {string} statusKey - Fulfilment status
 * @param {{ awaitingPayment?: boolean, isPickup?: boolean, hasDispute?: boolean }} [opts]
 * @returns {string}
 */
export function buyerActionLabel(statusKey, { awaitingPayment = false, isPickup = false } = {}) {
  switch (String(statusKey ?? "").toLowerCase()) {
    case "order_disputed":
      return "View dispute";
    case "payment_received":
      return "Awaiting approval";
    case "unpaid":
      return "Awaiting vendor's shipping fee";
    case "order_accepted":
      return awaitingPayment ? "Make payment now!" : "Processing order";
    case "order_processing":
      return isPickup ? "Vendor is preparing your order" : "Shipping in progress";
    case "order_shipping":
      return isPickup ? "Ready for pickup" : "Order shipped";
    case "order_out_for_delivery":
      return isPickup ? "Available for pickup" : "Out for delivery";
    case "order_confirmed":
      return "Release Funds To Complete Order";
    case "order_completed":
      return "Completed";
    case "order_cancelled":
      return "Order cancelled";
    case "order_rejected":
      return "Order rejected";
    default:
      return "Confirm delivery";
  }
}

/**
 * Countdown line under "Release Funds" (same wording as the app)
 * @param {number} deadlineMs - Epoch ms of the auto-release
 * @param {number} nowMs - Current epoch ms
 * @returns {string}
 */
export function releaseCountdownLabel(deadlineMs, nowMs) {
  if (!Number.isFinite(deadlineMs)) return "";
  const remaining = deadlineMs - nowMs;
  if (remaining <= 0) return "Releasing funds to the vendor…";
  const hours = Math.floor(remaining / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  const parts = hours > 0 ? `${hours}h ${minutes}m ${seconds}s` : minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
  return `Funds auto-release to the vendor in ${parts}`;
}
