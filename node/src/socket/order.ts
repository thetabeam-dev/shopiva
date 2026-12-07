import type { Namespace } from "socket.io";
import { db } from "../config/database.js";
import { orderTransformer } from "../transformers/business/order.js";
import { ordersTransformer as vendorOrdersTransformer } from "../transformers/business/orders.js";
import { ordersTransformer as customerOrdersTransformer } from "../transformers/buyer/orders.js";
import { notifyUser } from "../services/socketBroadcast.js";
import { createAndEmitNotification, appRoleToNotificationRole } from "../services/notifications.js";
import { sendFcmForActivities } from "../services/firebaseConfig.js";
import { hasDeviceTokens } from "../services/userDeviceTokens.js";
import { creditOrderPayoutToWallet, creditUserWallet } from "../models/wallet.js";
import { GetShopOwnerByShopIdService } from "../services/business/shop.js";
import { sendNotificationEmail } from "../services/email.js";
import { recordEscrowRelease, syncOrderEscrowStatus } from "../models/escrow.js";
import { nairaLabel, pushWalletFcm } from "../services/walletPush.js";
import { calculateEscrowFee, policy } from "../utils/escrow.js";
import { buyerRefundableAmounts } from "../utils/orderRefundAmounts.js";

function naira(amount: number) {
  return amount.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fcmMssg(
  event: string,
  amounts?: { shipping: number; goods: number },
  role?: string | null,
  stage?: string | null,
  cancelledBySelf?: boolean,
) {
  switch (event) {
    case "order_acceptance": {
      if (String(stage ?? "") === "order_rejected") {
        const refunded = Number(amounts?.goods ?? 0) + Number(amounts?.shipping ?? 0);
        if (role === "vendor") {
          return cancelledBySelf
            ? (refunded > 0
              ? `You rejected this order. The buyer was refunded ${nairaLabel(refunded)}, including the shipping fee.`
              : "You rejected this order.")
            : "This order was rejected.";
        }
        return refunded > 0
          ? `The seller rejected your order. ${nairaLabel(refunded)}, including the shipping fee, was returned to your wallet.`
          : "The seller rejected your order. Open DeeDyte to see the reason.";
      }
      const shipping = Number(amounts?.shipping ?? 0);
      const goods = Number(amounts?.goods ?? 0);
      const escrow = goods > 0
        ? calculateEscrowFee(Math.round(goods * 100), policy) / 100
        : 0;
      const total = shipping + goods + escrow;
      return `The seller has accepted your order and set the shipping fee at ₦${naira(shipping)}. The total amount for your order is ₦${naira(total)}. Any unused funds will be refunded to your DeeDyte wallet. Your order is now being processed.`;
    }

    case "order_processing":
      return "Your order is being prepared by the seller. We’ll keep you updated on its progress.";

    case "order_shipping":
      return "Your order has been shipped and is on its way to you.";

    case "order_shipping_updated":
      return "The seller updated the shipping details for your order. Open DeeDyte to see the latest method, tracking number, and delivery window.";

    case "order_out_for_delivery":
      return "Your order is out for delivery and should arrive soon. Please be available to receive it.";

    case "order_ready_for_pickup":
      return "Your order is ready for pickup at the vendor’s shop. Please collect it within the ready window.";

    case "order_delivered":
      return "Your order has been marked as delivered. Please confirm that you have received it.";

    case "order_confirmed":
      if (role === "vendor") {
        return "The buyer has confirmed receipt of your order. Please wait for the buyer to confirm their satisfaction before your payment is released.";
      }
      return "Your order has been confirmed as delivered! Please check your order and report any issues within 24 hours. If no issue is reported within this period, payment will be automatically released to the vendor.";

    case "order_disputed":
      return "A dispute has been raised for this order. We’ll review the matter and keep you informed.";

    case "order_cancelled":
      if (role === "vendor") {
        return cancelledBySelf
          ? "You cancelled this order."
          : "The buyer cancelled this order. Open DeeDyte to see the details.";
      }
      return cancelledBySelf
        ? "You cancelled this order. If a refund applies, we’ll provide updates on its progress."
        : "The seller cancelled your order. If a refund applies, we’ll provide updates on its progress.";

    default:
      return "There’s a new update regarding your order. Open DeeDyte to see the details.";
  }
}

/** Room name must match `client.join(\`user:${userId}\`)` in services/socket.ts */
function parseRecipientUserId(recipient: unknown): number | null {
  const userId = Number(recipient);
  return Number.isFinite(userId) ? userId : null;
}

type OrderSocketPayload = {
  result: unknown;
  list: unknown[];
};

async function buildOrderLists(orderId: unknown): Promise<{
  result: unknown;
  vendorList: unknown[];
  customerList: unknown[];
}> {
  const result = await orderTransformer(orderId);
  const order = (
    result as { order?: { shop_id?: string; customer_id?: string } }
  )?.order;
  const shopId = order?.shop_id;
  const customerId = order?.customer_id;

  const [vendorList, customerList] = await Promise.all([
    shopId != null ? vendorOrdersTransformer(shopId) : Promise.resolve([]),
    customerId != null
      ? customerOrdersTransformer(customerId)
      : Promise.resolve([]),
  ]);

  return { result, vendorList, customerList };
}

/** Tell the vendor a buyer created an unpaid order waiting on a shipping fee. */
export async function emitUnpaidOrderToVendor(orderId: unknown, vendorUserId: unknown): Promise<void> {
  const vendorId = Number(vendorUserId);
  if (!Number.isFinite(vendorId) || vendorId <= 0) return;
  const { result, vendorList } = await buildOrderLists(orderId);
  notifyUser(vendorId, "unpaid_order", { result, list: vendorList });
}

/** Tell the vendor the buyer paid, using the same payload shape as other order events. */
export async function emitBuyerPaymentToVendor(orderId: unknown, vendorUserId: unknown): Promise<void> {
  const vendorId = Number(vendorUserId);
  if (!Number.isFinite(vendorId) || vendorId <= 0) return;
  const { result, vendorList } = await buildOrderLists(orderId);
  notifyUser(vendorId, "payment_received", { result, list: vendorList });
}

function listForRole(
  role: string,
  vendorList: unknown[],
  customerList: unknown[],
): unknown[] {
  const r = role.toLowerCase();
  if (r === "vendor") return vendorList;
  if (r === "customer") return customerList;
  return [];
}

function emitOrderUpdateToUser(
  userId: unknown,
  event: string,
  result: unknown,
  list: unknown[],
  orderId: string | any,
  actorId: string | any,
  notificationRole: unknown,
  stage?: unknown,
  cancelledBySelf?: boolean,
): void {
  const id = parseRecipientUserId(userId);
  if (id == null) {
    console.warn(`[order] skip ${event}: invalid user id`, userId);
    return;
  }
  notifyUser(id, event, { result, list });
  const role = appRoleToNotificationRole(notificationRole);
  const sourceId = Number(orderId);

  void db().then(async (pool) => {
    let amounts: { shipping: number; goods: number } | undefined;
    if (event === "order_acceptance") {
      const { rows } = await pool.query<{
        shipping_fee: string | number | null;
        amount_paid: string | number | null;
        discount_amount: string | number | null;
        shipping_subsidy: string | number | null;
        total_paid: string | number | null;
      }>(
        `SELECT shipping_fee, amount_paid, discount_amount, shipping_subsidy, total_paid
         FROM orders WHERE id = $1`,
        [orderId],
      );
      const storedFee = Number(rows[0]?.shipping_fee ?? 0);
      let shippingOverride = Number.isFinite(storedFee) ? storedFee : 0;
      if (String(stage ?? "") === "order_rejected") {
        const paid = await pool.query<{ meta: unknown }>(
          `SELECT meta FROM order_events
           WHERE order_id = $1 AND stage = 'payment_received'
           ORDER BY created_at DESC LIMIT 1`,
          [orderId],
        );
        const paidMeta = paid.rows[0]?.meta;
        const paidRecord = paidMeta && typeof paidMeta === "object"
          ? (paidMeta as Record<string, unknown>)
          : {};
        const estimated = Number(paidRecord.estimated_shipping_fee);
        if (Number.isFinite(estimated) && estimated > shippingOverride) {
          shippingOverride = estimated;
        }
      }
      const paidParts = buyerRefundableAmounts(rows[0] ?? {}, {
        shippingOverride,
      });
      amounts = {
        shipping: paidParts.shippingPaid,
        goods: paidParts.goodsPaid,
      };
    }
    let msg = fcmMssg(event, amounts, role, stage != null ? String(stage) : null, cancelledBySelf);
    let pushTitle = "Order Update";
    if (event === "order_shipping_updated") {
      pushTitle = "Shipping details updated";
      const { rows: shipRows } = await pool.query<{
        shipping_method: string | null;
        tracking_number: string | null;
        logistic_provider: string | null;
        estimated_delivery_date: string | null;
      }>(
        `SELECT shipping_method, tracking_number, logistic_provider, estimated_delivery_date
         FROM orders WHERE id = $1 LIMIT 1`,
        [orderId],
      );
      const ship = shipRows[0];
      const method = String(ship?.shipping_method ?? "")
        .replace(/_/g, " ")
        .trim() || "updated";
      const window = String(ship?.estimated_delivery_date ?? "")
        .replace(/_/g, " ")
        .trim();
      const provider = String(ship?.logistic_provider ?? "").trim();
      const tracking = String(ship?.tracking_number ?? "").trim();
      const parts = [`The seller updated shipping for order #${sourceId}. Method: ${method}.`];
      if (provider) parts.push(`Provider: ${provider}.`);
      if (tracking) parts.push(`Tracking number: ${tracking}.`);
      if (window) parts.push(`Expected delivery: ${window}.`);
      msg = parts.join(" ");
    }
    if (role && Number.isFinite(sourceId) && sourceId > 0) {
      await createAndEmitNotification({
        recipientId: id,
        title: pushTitle,
        message: msg,
        sourceType: "order",
        sourceId,
        role,
      });
    }

    const { rows: tokenRows } = await pool.query<{
      devicetoken: string | null;
      email: string | null;
      fname: string | null;
    }>(
      `SELECT devicetoken, email, fname FROM users WHERE id = $1`,
      [id],
    );
    const deviceToken = tokenRows[0]?.devicetoken;
    if (hasDeviceTokens(deviceToken)) {
      await sendFcmForActivities(
        deviceToken,
        pushTitle,
        msg,
        null,
        { type: "order", order_id: orderId, role },
      );
    }
    if (event === "order_shipping_updated") {
      const email = String(tokenRows[0]?.email ?? "").trim();
      if (email) {
        await sendNotificationEmail(email, {
          fname: String(tokenRows[0]?.fname ?? "").trim() || "there",
          title: pushTitle,
          message: msg,
        });
      }
    }
    const { rows: [{ devicetoken: vendorDevicetoken }] } = await pool.query(`SELECT devicetoken FROM users WHERE id = $1`, [id]);
    if (event === "order_disputed") {
      sendFcmForActivities(
        vendorDevicetoken /**token */,
        "Order Update" /** title */,
        msg /**body */,
        "null" /** media */,
        { type: "order", order_id: orderId, role } /** meta */,
      );
    }
  }).catch((err) => {
    console.error(`[order] ${event} buyer notification failed`, err);
  });
}

/**
 * Push order detail + role-appropriate list to recipient and actor (socket rooms).
 * Ack should return the same payload shape for the actor's list.
 */
async function broadcastOrderUpdate(
  event: string,
  orderId: unknown,
  actorType: unknown,
  actorId: unknown,
  recipient: unknown,
  stage?: unknown,
): Promise<OrderSocketPayload> {
  const { result, vendorList, customerList } = await buildOrderLists(orderId);
  const actor = String(actorType ?? "").toLowerCase();
  const recipientRole =
    actor === "vendor" ? "customer" : actor === "customer" ? "vendor" : "";

  const actorList = listForRole(actor, vendorList, customerList);
  const recipientList = listForRole(recipientRole, vendorList, customerList);

  const rejected = event === "order_acceptance" && String(stage ?? "") === "order_rejected";
  emitOrderUpdateToUser(recipient, event, result, recipientList, orderId, actorId, recipientRole, stage);
  if (event === "order_confirmed" || event === "order_cancelled" || rejected) {
    emitOrderUpdateToUser(
      actorId,
      event,
      result,
      actorList,
      orderId,
      actorId,
      actor,
      stage,
      event === "order_cancelled" || rejected,
    );
  }

  return { result, list: actorList };
}

export const handleOrderAcceptance = async (
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  try {
    const p = await db();

    const {
      order_id,
      event_type,
      stage,
      actor_type,
      actor_id,
      outcome,
      notes,
      meta,
      recipient,
      reason,
    } = payload;

    const { rows } = await p.query(
      `
                INSERT INTO order_events
                (
                    order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at
                )
                VALUES(
                    $1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW()
                )
                RETURNING *
            `,
      [
        order_id,
        event_type,
        stage,
        actor_type,
        actor_id,
        outcome,
        notes || "",
        JSON.stringify(meta || { reason }),
      ],
    );

    if (rows.length > 0) {
      await updateFulfillmentStatus(stage, order_id);
      const metaObj =
        meta && typeof meta === "object" ? (meta as Record<string, any>) : null;
      const fulfillment_duration = metaObj?.fulfillment_duration ?? null;
      if (fulfillment_duration != null) {
        await updateShipping(fulfillment_duration, order_id);
      }
      if (String(stage ?? "") === "order_rejected") {
        try {
          const current = await p.query<{
            amount_paid: string | number | null;
            shipping_fee: string | number | null;
            discount_amount: string | number | null;
            shipping_subsidy: string | number | null;
            total_paid: string | number | null;
            customer_id: string | number | null;
            payment_status: string | null;
          }>(
            `SELECT amount_paid, shipping_fee, discount_amount, shipping_subsidy, total_paid,
                    customer_id, payment_status
             FROM orders WHERE id = $1`,
            [order_id],
          );
          const paid = String(current.rows[0]?.payment_status ?? "").toLowerCase() === "success";
          const buyerId = Number(current.rows[0]?.customer_id);
          const storedShipping = Number(current.rows[0]?.shipping_fee ?? 0);
          const paidEvent = await p.query<{ meta: unknown }>(
            `SELECT meta FROM order_events
             WHERE order_id = $1 AND stage = 'payment_received'
             ORDER BY created_at DESC LIMIT 1`,
            [order_id],
          );
          const paidMeta = paidEvent.rows[0]?.meta;
          const paidRecord = paidMeta && typeof paidMeta === "object"
            ? (paidMeta as Record<string, unknown>)
            : {};
          const estimated = Number(paidRecord.estimated_shipping_fee);
          const shippingOverride = Math.max(
            Number.isFinite(storedShipping) ? storedShipping : 0,
            Number.isFinite(estimated) ? estimated : 0,
          );
          const paidParts = buyerRefundableAmounts(current.rows[0] ?? {}, {
            shippingOverride,
          });
          const refundNaira = paidParts.totalPaid;
          if (paid && refundNaira > 0 && Number.isFinite(buyerId) && buyerId > 0) {
            const refundKobo = Math.round(refundNaira * 100);
            const credit = await creditUserWallet(
              buyerId,
              refundKobo,
              `order:${order_id}:reject-refund`,
              `Refund for rejected order #${order_id}`,
            );
            // Escrow was funded on gross goods; clear that hold even though wallet refund is net.
            const goodsKobo = Math.round(Math.max(0, paidParts.goodsGross) * 100);
            if (goodsKobo > 0) {
              await p.query(
                `UPDATE escrow_transactions
                 SET amount_refunded_kobo = amount_refunded_kobo + $2,
                     status = 'refunded',
                     refunded_at = NOW(),
                     updated_at = NOW()
                 WHERE order_id = $1
                   AND amount_released_kobo + amount_refunded_kobo + $2 <= amount_held_kobo`,
                [order_id, goodsKobo],
              );
              await syncOrderEscrowStatus(Number(order_id));
            }
            if (credit.credited) {
              notifyUser(buyerId, "wallet_credited", {
                balance_kobo: credit.balance_kobo,
                transactions: credit.transactions ?? [],
              });
            }
          }
        } catch (refundErr) {
          console.error("[order] reject refund failed:", refundErr);
        }
      }
      const shippingFee = Number(metaObj?.shipping_fee);
      if (Number.isFinite(shippingFee) && shippingFee >= 0 && stage !== "order_rejected") {
        const current = await p.query<{ shipping_fee: string | number | null; customer_id: string | number | null }>(
          `SELECT shipping_fee, customer_id FROM orders WHERE id = $1`,
          [order_id],
        );
        const paidEvent = await p.query<{ meta: unknown }>(
          `SELECT meta FROM order_events
           WHERE order_id = $1 AND stage = 'payment_received'
           ORDER BY created_at DESC LIMIT 1`,
          [order_id],
        );
        const paidMeta = paidEvent.rows[0]?.meta;
        const paidRecord = paidMeta && typeof paidMeta === "object"
          ? (paidMeta as Record<string, unknown>)
          : {};
        const chargedEstimate = Number(paidRecord.estimated_shipping_fee);
        const clientEstimate = Number(metaObj?.estimated_shipping_fee);
        const deductedShipping = [chargedEstimate, clientEstimate, Number(current.rows[0]?.shipping_fee ?? 0)]
          .filter((value) => Number.isFinite(value) && value > 0)
          .reduce((max, value) => Math.max(max, value), 0);
        const finalShippingFee = deductedShipping > 0 ? deductedShipping : shippingFee;
        const goodsForPromo = Number(
          (await p.query<{ amount_paid: string | number | null }>(
            `SELECT amount_paid FROM orders WHERE id = $1`,
            [order_id],
          )).rows[0]?.amount_paid ?? 0,
        );
        const { calculateFreeShipping } = await import("../config/promotion.js");
        const freeShip = calculateFreeShipping({
          subtotal: goodsForPromo,
          shippingFee: finalShippingFee,
        });
        await p.query(
          `UPDATE orders
           SET shipping_fee = $1,
               shipping_subsidy = $2,
               total_paid = GREATEST(0, COALESCE(amount_paid, 0) - COALESCE(discount_amount, 0))
                 + GREATEST(0, $1 - $2),
               updated_at = NOW()
           WHERE id = $3`,
          [finalShippingFee, freeShip.shippingSubsidy, order_id],
        );
        try {
          const { recordPlatformPromoAbsorptionForOrder } = await import(
            "../services/platformPromoAbsorption.js"
          );
          await recordPlatformPromoAbsorptionForOrder(Number(order_id));
        } catch (err) {
          console.error("platform promo absorption record failed", err);
        }
      }
      const orderPayload = await broadcastOrderUpdate(
        "order_acceptance",
        order_id,
        actor_type,
        actor_id,
        recipient,
        stage,
      );
      if (typeof ack === "function") {
        ack({
          success: true,
          message: "Order event recorded successfully",
          error: null,
          result: orderPayload.result,
          list: orderPayload.list,
        });
      }
    } else {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Failed to record order event",
          error: "No rows inserted",
          result: null,
        });
      }
    }
  } catch (error) {
    console.error("Error handling order acceptance:", error);
    if (typeof ack === "function") {
      ack({
        success: false,
        message: "Error processing order event",
        error: error instanceof Error ? error.message : "Unknown error",
        result: null,
      });
    }
  }
};

export const handleOrderProcessing = async (
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  try {
    const p = await db();

    const {
      order_id,
      event_type,
      stage,
      actor_type,
      actor_id,
      outcome,
      notes,
      meta,
      recipient,
      reason,
    } = payload;

    const { rows } = await p.query(
      `
                INSERT INTO order_events
                (
                    order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at
                )
                VALUES(
                    $1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW()
                )
                RETURNING *
            `,
      [
        order_id,
        event_type,
        stage,
        actor_type,
        actor_id,
        outcome,
        notes || "",
        JSON.stringify(meta || { reason }),
      ],
    );

    if (rows.length > 0) {
      await updateFulfillmentStatus(stage, order_id);
      const metaObj =
        meta && typeof meta === "object" ? (meta as Record<string, any>) : null;
      const fulfillment_duration = metaObj?.fulfillment_duration ?? null;
      if (fulfillment_duration != null) {
        await updateShipping(fulfillment_duration, order_id);
      }
      const orderPayload = await broadcastOrderUpdate(
        "order_processing",
        order_id,
        actor_type,
        actor_id,
        recipient,
      );
      if (typeof ack === "function") {
        ack({
          success: true,
          message: "Order event recorded successfully",
          error: null,
          result: orderPayload.result,
          list: orderPayload.list,
        });
      }
    } else {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Failed to record order event",
          error: "No rows inserted",
          result: null,
        });
      }
    }
  } catch (error) {
    console.error("Error handling order acceptance:", error);
    if (typeof ack === "function") {
      ack({
        success: false,
        message: "Error processing order event",
        error: error instanceof Error ? error.message : "Unknown error",
        result: null,
      });
    }
  }
};

export const handleOrderShipping = async (
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  try {
    const p = await db();

    const {
      order_id,
      event_type,
      stage,
      actor_type,
      actor_id,
      outcome,
      notes,
      meta,
      recipient,
      reason,
    } = payload;

    const shippingMeta =
      meta && typeof meta === "object" ? (meta as Record<string, unknown>) : null;
    const shippingMethod = shippingMeta?.shipping_method ?? null;
    const isPickupOrder =
      String(shippingMeta?.fulfillment ?? "").trim().toLowerCase() === "pickup" ||
      String(shippingMethod ?? "").trim() === "customer_pickup" ||
      (await orderIsCustomerPickup(p, order_id));
    if (!isPickupOrder && shippingRequiresLogistics(shippingMethod)) {
      await assertTrackingPhoneNotVendorContact(
        p,
        order_id,
        shippingMeta?.tracking_id,
        shippingMethod,
      );
    }

    // Pickup skips the shipping stage: processing → ready for pickup (out_for_delivery).
    const resolvedStage = isPickupOrder
      ? "order_out_for_delivery"
      : (stage || "order_shipping");
    const resolvedEventType = isPickupOrder
      ? "delivery"
      : (event_type || "shipping");
    const eventMeta = {
      ...(shippingMeta && typeof shippingMeta === "object" ? shippingMeta : {}),
      ...(reason != null ? { reason } : {}),
      fulfillment: isPickupOrder ? "pickup" : (shippingMeta?.fulfillment ?? "delivery"),
      shipping_method: isPickupOrder
        ? "customer_pickup"
        : (shippingMeta?.shipping_method ?? null),
      skipped_shipping_stage: isPickupOrder ? true : undefined,
    };

    const { rows } = await p.query(
      `
                INSERT INTO order_events
                (
                    order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at
                )
                VALUES(
                    $1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW()
                )
                RETURNING *
            `,
      [
        order_id,
        resolvedEventType,
        resolvedStage,
        actor_type,
        actor_id,
        outcome,
        notes || "",
        JSON.stringify(eventMeta),
      ],
    );

    if (rows.length > 0) {
      await updateFulfillmentStatus(resolvedStage, order_id);
      const metaObj = eventMeta as Record<string, any>;
      const estimated_delivery = metaObj?.estimated_delivery ?? null;
      if (estimated_delivery != null) {
        await updateShipping(estimated_delivery, order_id);
      }
      const shipping_method = isPickupOrder
        ? "customer_pickup"
        : (metaObj?.shipping_method ?? null);
      const tracking_id = shippingRequiresLogistics(shipping_method)
        ? (metaObj?.tracking_id ?? null)
        : null;
      const logistic_provider = shippingRequiresLogistics(shipping_method)
        ? (metaObj?.logistic_provider ?? null)
        : null;
      if (shipping_method !== null) {
        await updateShippingMethod(
          shipping_method,
          tracking_id,
          logistic_provider,
          order_id,
        );
      }
      const broadcastEvent = isPickupOrder
        ? "order_ready_for_pickup"
        : "order_shipping";
      const orderPayload = await broadcastOrderUpdate(
        broadcastEvent,
        order_id,
        actor_type,
        actor_id,
        recipient,
        resolvedStage,
      );
      if (typeof ack === "function") {
        ack({
          success: true,
          message: isPickupOrder
            ? "Order marked ready for pickup"
            : "Order event recorded successfully",
          error: null,
          result: orderPayload.result,
          list: orderPayload.list,
        });
      }
    } else {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Failed to record order event",
          error: "No rows inserted",
          result: null,
        });
      }
    }
  } catch (error) {
    console.error("Error handling order shipping:", error);
    if (typeof ack === "function") {
      ack({
        success: false,
        message: error instanceof Error ? error.message : "Error processing order event",
        error: error instanceof Error ? error.message : "Unknown error",
        result: null,
      });
    }
  }
};

const EDITABLE_SHIPPING_STATUSES = new Set([
  "order_shipping",
  "order_out_for_delivery",
  "order_delivered",
]);

export const handleUpdateOrderShippingDetails = async (
  userId: number,
  _nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  try {
    const p = await db();
    const order_id = payload.order_id;
    const meta =
      payload.meta && typeof payload.meta === "object"
        ? (payload.meta as Record<string, unknown>)
        : payload;

    const { rows: orderRows } = await p.query<{
      fulfillment_status: string | null;
      ownerid: string | number | null;
      customer_id: string | number | null;
    }>(
      `SELECT o.fulfillment_status, s.ownerid, o.customer_id
       FROM orders o
       INNER JOIN shops s ON s.id::text = trim(o.shop_id::text)
       WHERE o.id = $1
       LIMIT 1`,
      [order_id],
    );
    const row = orderRows[0];
    if (!row) {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Order not found",
          error: "not_found",
          result: null,
        });
      }
      return;
    }
    if (Number(row.ownerid) !== Number(userId)) {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Only the vendor can edit shipping details",
          error: "forbidden",
          result: null,
        });
      }
      return;
    }
    const status = String(row.fulfillment_status ?? "");
    if (!EDITABLE_SHIPPING_STATUSES.has(status)) {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Shipping details can be edited after the order is in shipping",
          error: "invalid_status",
          result: null,
        });
      }
      return;
    }

    const isPickupOrder =
      String(meta.fulfillment ?? "").trim().toLowerCase() === "pickup" ||
      (await orderIsCustomerPickup(p, order_id));
    const shipping_method = isPickupOrder
      ? "customer_pickup"
      : (meta.shipping_method ?? null);
    const estimated_delivery = meta.estimated_delivery ?? null;
    const tracking_id = shippingRequiresLogistics(shipping_method)
      ? (meta.tracking_id ?? null)
      : null;
    const logistic_provider = shippingRequiresLogistics(shipping_method)
      ? (meta.logistic_provider ?? null)
      : null;

    if (!shipping_method) {
      throw new Error("Select a shipping method.");
    }
    if (!estimated_delivery) {
      throw new Error("Select an expected delivery window.");
    }
    if (shippingRequiresLogistics(shipping_method)) {
      if (!String(logistic_provider ?? "").trim()) {
        throw new Error("Enter the logistics provider.");
      }
      await assertTrackingPhoneNotVendorContact(
        p,
        order_id,
        tracking_id,
        shipping_method,
      );
    }

    await p.query(
      `UPDATE orders
       SET shipping_method = $1,
           tracking_number = $2,
           logistic_provider = $3,
           estimated_delivery_date = $4
       WHERE id = $5`,
      [
        shipping_method,
        tracking_id,
        logistic_provider,
        estimated_delivery,
        order_id,
      ],
    );

    const orderPayload = await broadcastOrderUpdate(
      "order_shipping_updated",
      order_id,
      "vendor",
      userId,
      row.customer_id,
    );
    if (typeof ack === "function") {
      ack({
        success: true,
        message: "Shipping details updated",
        error: null,
        result: orderPayload.result,
        list: orderPayload.list,
      });
    }
  } catch (error) {
    if (typeof ack === "function") {
      ack({
        success: false,
        message: error instanceof Error ? error.message : "Could not update shipping details",
        error: error instanceof Error ? error.message : "Unknown error",
        result: null,
      });
    }
  }
};

export const handleOrderOutForDelivery = async (
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  try {
    const p = await db();

    const {
      order_id,
      event_type,
      stage,
      actor_type,
      actor_id,
      outcome,
      notes,
      meta,
      recipient,
      reason,
    } = payload;

    const { rows: shipRows } = await p.query<{
      shipping_method: string | null;
      fulfillment_status: string | null;
    }>(
      `SELECT shipping_method, fulfillment_status FROM orders WHERE id = $1 LIMIT 1`,
      [order_id],
    );
    const shippingMethod = String(shipRows[0]?.shipping_method ?? "");
    const priorStatus = String(shipRows[0]?.fulfillment_status ?? "");
    const metaObjIn =
      meta && typeof meta === "object" ? (meta as Record<string, unknown>) : {};
    const isPickupOrder =
      String(metaObjIn.fulfillment ?? "").trim().toLowerCase() === "pickup" ||
      shippingMethod === "customer_pickup" ||
      (await orderIsCustomerPickup(p, order_id));
    // Pickup already lands on out_for_delivery when marked ready; allow a no-op advance.
    if (
      isPickupOrder
      && priorStatus === "order_out_for_delivery"
      && String(stage ?? "") === "order_out_for_delivery"
    ) {
      const orderPayload = await broadcastOrderUpdate(
        "order_ready_for_pickup",
        order_id,
        actor_type,
        actor_id,
        recipient,
        stage,
      );
      if (typeof ack === "function") {
        ack({
          success: true,
          message: "Order is already ready for pickup",
          error: null,
          result: orderPayload.result,
          list: orderPayload.list,
        });
      }
      return;
    }
    if (!isPickupOrder && shippingRequiresLogistics(shippingMethod)) {
      const pickup = String(metaObjIn.pickup_station_address ?? "").trim();
      if (pickup.length < 8) {
        if (typeof ack === "function") {
          ack({
            success: false,
            message:
              "Enter the pickup station address. This is required when shipping is not self delivery.",
            error: "pickup_station_required",
            result: null,
          });
        }
        return;
      }
      const riderDigits = String(metaObjIn.rider_contact ?? "").replace(/\D/g, "");
      if (riderDigits.length !== 11 || !riderDigits.startsWith("0")) {
        if (typeof ack === "function") {
          ack({
            success: false,
            message:
              "Enter an 11-digit rider phone number starting with 0. This is required when shipping is not self delivery.",
            error: "rider_contact_required",
            result: null,
          });
        }
        return;
      }
    }

    const { rows } = await p.query(
      `
                INSERT INTO order_events
                (
                    order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at
                )
                VALUES(
                    $1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW()
                )
                RETURNING *
            `,
      [
        order_id,
        event_type,
        stage,
        actor_type,
        actor_id,
        outcome,
        notes || "",
        JSON.stringify(meta || { reason }),
      ],
    );

    if (rows.length > 0) {
      await updateFulfillmentStatus(stage, order_id);
      const metaObj =
        meta && typeof meta === "object" ? (meta as Record<string, any>) : null;
      const expected_delivery = metaObj?.expected_delivery ?? null;
      if (expected_delivery !== null) {
        await updateShipping(expected_delivery, order_id);
      }
      const orderPayload = await broadcastOrderUpdate(
        "order_out_for_delivery",
        order_id,
        actor_type,
        actor_id,
        recipient,
      );
      if (typeof ack === "function") {
        ack({
          success: true,
          message: "Order event recorded successfully",
          error: null,
          result: orderPayload.result,
          list: orderPayload.list,
        });
      }
    } else {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Failed to record order event",
          error: "No rows inserted",
          result: null,
        });
      }
    }
  } catch (error) {
    console.error("Error handling order acceptance:", error);
    if (typeof ack === "function") {
      ack({
        success: false,
        message: "Error processing order event",
        error: error instanceof Error ? error.message : "Unknown error",
        result: null,
      });
    }
  }
};

export const handleOrderDelivered = async (
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  console.log(payload);
  try {
    const p = await db();

    const {
      order_id,
      event_type,
      stage,
      actor_type,
      actor_id,
      outcome,
      notes,
      meta,
      recipient,
      reason,
    } = payload;

    const { rows } = await p.query(
      `
                INSERT INTO order_events
                (
                    order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at
                )
                VALUES(
                    $1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW()
                )
                RETURNING *
            `,
      [
        order_id,
        event_type,
        stage,
        actor_type,
        actor_id,
        outcome,
        notes || "",
        JSON.stringify(meta || { reason }),
      ],
    );

    if (rows.length > 0) {
      await updateFulfillmentStatus(stage, order_id);

      const orderPayload = await broadcastOrderUpdate(
        "order_delivered",
        order_id,
        actor_type,
        actor_id,
        recipient,
      );
      if (typeof ack === "function") {
        ack({
          success: true,
          message: "Order event recorded successfully",
          error: null,
          result: orderPayload.result,
          list: orderPayload.list,
        });
      }
    } else {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Failed to record order event",
          error: "No rows inserted",
          result: null,
        });
      }
    }
  } catch (error) {
    console.error("Error handling order acceptance:", error);
    if (typeof ack === "function") {
      ack({
        success: false,
        message: "Error processing order event",
        error: error instanceof Error ? error.message : "Unknown error",
        result: null,
      });
    }
  }
};

export const handleOrderConfirmation = async (
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  try {
    const p = await db();

    const {
      order_id,
      event_type,
      stage,
      actor_type,
      actor_id,
      outcome,
      notes,
      meta,
      recipient,
      reason,
    } = payload;
    console.log("recipient: ", recipient);

    const { rows } = await p.query(
      `
      INSERT INTO order_events
      (
        order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at
      )
      VALUES(
        $1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW()
      )
      RETURNING *
      `,
      [
        order_id,
        event_type,
        stage,
        actor_type,
        actor_id,
        outcome,
        notes || "",
        JSON.stringify(meta || { reason }),
      ],
    );

    if (rows.length > 0) {
      await updateFulfillmentStatus(stage, order_id);

      const orderPayload = await broadcastOrderUpdate(
        "order_confirmed",
        order_id,
        actor_type,
        actor_id,
        recipient,
      );
      if (typeof ack === "function") {
        ack({
          success: true,
          message: "Order event recorded successfully",
          error: null,
          result: orderPayload.result,
          list: orderPayload.list,
        });
      }
    } else {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Failed to record order event",
          error: "No rows inserted",
          result: null,
        });
      }
    }
  } catch (error) {
    console.error("Error handling order confirmation:", error);
    if (typeof ack === "function") {
      ack({
        success: false,
        message: "Error processing order event",
        error: error instanceof Error ? error.message : "Unknown error",
        result: null,
      });
    }
  }
};

/** Platform commission on the goods amount only; shipping is passed to the vendor in full. */
const ORDER_COMMISSION_RATE = 0.03;

/** How long after the buyer confirms before funds go to the vendor automatically. */
export const ORDER_PAYOUT_HOLD_HOURS = 24;

async function notifyShopOfPayout(payout: { shop_id: unknown; order_id: unknown; net_naira: number }): Promise<void> {
  try {
    const owner = await GetShopOwnerByShopIdService(Number(payout.shop_id));
    const vendorId = Number(owner?.id);
    const orderId = Number(payout.order_id);
    if (!Number.isFinite(vendorId) || vendorId <= 0 || !Number.isFinite(orderId) || orderId <= 0) return;

    const title = "Payout Sent";
    const message = `A payout of ${nairaLabel(payout.net_naira)} for order #${orderId} has been added to your wallet.`;

    await createAndEmitNotification({
      recipientId: vendorId,
      title,
      message,
      sourceType: "order",
      sourceId: orderId,
      role: "vendor",
    });

    const pool = await db();
    const { rows } = await pool.query<{ devicetoken: string | null; email: string | null; fname: string | null }>(
      `SELECT devicetoken, email, fname FROM users WHERE id = $1`,
      [vendorId],
    );
    const token = rows[0]?.devicetoken;
    if (hasDeviceTokens(token)) {
      await sendFcmForActivities(token, title, message, null, {
        type: "order",
        order_id: orderId,
        role: "vendor",
      });
    }

    const email = String(rows[0]?.email ?? owner.email ?? "").trim();
    if (email) {
      await sendNotificationEmail(email, {
        fname: String(rows[0]?.fname ?? owner.fname ?? "there"),
        title,
        message,
      });
    }
  } catch (err) {
    console.error("notifyShopOfPayout failed", err);
  }
}

/**
 * Pays a confirmed order out of escrow to the vendor's wallet and marks it
 * `order_completed`. Used by the buyer's "Release Funds" button and by the
 * auto-release job; the order row lock makes the two safe to race.
 */
export async function releaseOrderFunds(
  orderId: number,
  actor: { type: "customer" | "system"; id: number | null },
): Promise<{ released: boolean; message: string }> {
  const pool = await db();
  const client = await pool.connect();
  let shopId = "";
  let customerId = 0;
  let netNaira = 0;
  let grossKobo = 0;
  let credit: Awaited<ReturnType<typeof creditOrderPayoutToWallet>>;
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{
      shop_id: string;
      customer_id: string;
      amount_paid: string | number | null;
      total_paid: string | number | null;
      fulfillment_status: string | null;
    }>(
      `SELECT shop_id, customer_id, amount_paid, total_paid, fulfillment_status FROM orders WHERE id = $1 FOR UPDATE`,
      [orderId],
    );
    const order = rows[0];
    if (!order) {
      await client.query("ROLLBACK");
      return { released: false, message: "Order not found." };
    }
    if (actor.type === "customer" && String(order.customer_id) !== String(actor.id)) {
      await client.query("ROLLBACK");
      return { released: false, message: "Only the buyer can release funds for this order." };
    }
    if (order.fulfillment_status !== "order_confirmed") {
      await client.query("ROLLBACK");
      return {
        released: false,
        message: order.fulfillment_status === "order_completed"
          ? "Funds for this order have already been released."
          : "Funds can only be released after you confirm the order.",
      };
    }

    shopId = String(order.shop_id);
    customerId = Number(order.customer_id);
    const gross = Number(order.total_paid ?? 0);
    const goods = Math.max(0, Number(order.amount_paid ?? 0) || 0);
    const commission = Number((goods * ORDER_COMMISSION_RATE).toFixed(2));
    netNaira = Number((gross - commission).toFixed(2));
    credit = await creditOrderPayoutToWallet({
      shopId,
      orderId,
      grossNaira: gross,
      commissionNaira: commission,
      netNaira,
    });
    if (!credit.credited && !credit.duplicate) {
      await client.query("ROLLBACK");
      return { released: false, message: "The vendor's wallet could not be credited. Please try again later." };
    }

    grossKobo = Math.round(gross * 100);
    await client.query(
      `UPDATE orders SET fulfillment_status = 'order_completed', updated_at = NOW() WHERE id = $1`,
      [orderId],
    );
    await client.query(
      `INSERT INTO order_events
         (order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at)
       VALUES ($1, 'completion', 'order_completed', $2, $3, 'success', '', $4::jsonb, NOW())`,
      [
        orderId,
        actor.type,
        actor.id != null ? String(actor.id) : null,
        JSON.stringify({ gross_naira: gross, commission_naira: commission, net_naira: netNaira }),
      ],
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  // Runs after COMMIT: it updates the order row on another connection.
  await recordEscrowRelease(orderId, grossKobo).catch((err) =>
    console.error(`[order] escrow release record failed for #${orderId}`, err),
  );

  if (credit.credited && credit.userId) {
    notifyUser(credit.userId, "wallet_credited", {
      balance_kobo: credit.balance_kobo,
      transactions: credit.transactions ?? [],
    });
    await notifyShopOfPayout({ shop_id: shopId, order_id: orderId, net_naira: netNaira });
  }

  const { result, vendorList, customerList } = await buildOrderLists(orderId);
  if (credit.userId) notifyUser(credit.userId, "order_completed", { result, list: vendorList });
  if (customerId > 0) {
    notifyUser(customerId, "order_completed", { result, list: customerList });
    await createAndEmitNotification({
      recipientId: customerId,
      title: "Order completed",
      message: `Funds for order #${orderId} were released to the vendor. Thanks for shopping on DeeDyte.`,
      sourceType: "order",
      sourceId: orderId,
      role: "buyer",
    }).catch(() => {});
  }
  return { released: true, message: "Funds released. Your order is complete." };
}

/** Confirmed orders whose hold period has passed, by the buyer's confirmation time. */
export async function autoReleaseConfirmedOrders(): Promise<void> {
  const pool = await db();
  const { rows } = await pool.query<{ id: number }>(
    `SELECT o.id
     FROM orders o
     WHERE o.fulfillment_status = 'order_confirmed'
       AND COALESCE(
             (SELECT MAX(e.created_at) FROM order_events e
              WHERE e.order_id::text = o.id::text AND e.stage = 'order_confirmed'),
             o.updated_at
           ) <= NOW() - ($1 || ' hours')::interval`,
    [String(ORDER_PAYOUT_HOLD_HOURS)],
  );
  for (const row of rows) {
    try {
      await releaseOrderFunds(Number(row.id), { type: "system", id: null });
    } catch (err) {
      console.error(`[order] auto release failed for #${row.id}`, err);
    }
  }
}

/** Buyer taps "Release Funds To Complete Order". */
export const handleOrderReleaseFunds = async (
  userId: number,
  _nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  const reply = (body: Record<string, unknown>) => {
    if (typeof ack === "function") ack(body);
  };
  try {
    const orderId = Number(payload.order_id);
    if (!Number.isFinite(orderId) || orderId <= 0) {
      reply({ success: false, message: "Invalid order.", error: "invalid_order", result: null });
      return;
    }
    const out = await releaseOrderFunds(orderId, { type: "customer", id: userId });
    if (!out.released) {
      reply({ success: false, message: out.message, error: out.message, result: null });
      return;
    }
    const { result, customerList } = await buildOrderLists(orderId);
    reply({ success: true, message: out.message, error: null, result, list: customerList });
  } catch (error) {
    console.error("Error releasing order funds:", error);
    reply({
      success: false,
      message: "Could not release funds. Please try again.",
      error: error instanceof Error ? error.message : "Unknown error",
      result: null,
    });
  }
};

export const handleOrderCancellation = async (
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack: unknown,
) => {
  try {
    const p = await db();

    const {
      order_id,
      event_type,
      stage,
      actor_type,
      actor_id,
      outcome,
      notes,
      meta,
      recipient,
      reason,
    } = payload;
    console.log("payload: ", payload);

    const { rows } = await p.query(
      `
                INSERT INTO order_events
                (
                    order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at
                )
                VALUES(
                    $1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW()
                )
                RETURNING *
            `,
      [
        order_id,
        event_type,
        stage,
        actor_type,
        actor_id,
        outcome,
        notes || "",
        JSON.stringify(meta || { reason }),
      ],
    );

    if (rows.length > 0) {
      const beforeShip = await p.query<{
        fulfillment_status: string | null;
        amount_paid: string | number | null;
        shipping_fee: string | number | null;
        discount_amount: string | number | null;
        shipping_subsidy: string | number | null;
        total_paid: string | number | null;
        customer_id: string | number | null;
        payment_status: string | null;
        ownerid: string | number | null;
      }>(
        `SELECT o.fulfillment_status, o.amount_paid, o.shipping_fee, o.discount_amount,
                o.shipping_subsidy, o.total_paid, o.customer_id, o.payment_status, s.ownerid
         FROM orders o
         LEFT JOIN shops s ON s.id::text = trim(o.shop_id::text)
         WHERE o.id = $1`,
        [order_id],
      );
      const priorStatus = String(beforeShip.rows[0]?.fulfillment_status ?? "");
      const afterShipping = ["order_shipping", "order_out_for_delivery"].includes(priorStatus);
      const shipped = afterShipping || [
        "order_delivered",
        "order_confirmed",
        "order_completed",
      ].includes(priorStatus);
      const paid = String(beforeShip.rows[0]?.payment_status ?? "").toLowerCase() === "success";
      const buyerId = Number(beforeShip.rows[0]?.customer_id);
      const vendorId = Number(beforeShip.rows[0]?.ownerid);
      const paidParts = buyerRefundableAmounts(beforeShip.rows[0] ?? {});
      const goodsPaid = paidParts.goodsPaid;
      const shippingGross = paidParts.shipGross;
      const buyerCancelled = String(actor_type ?? "") === "customer";
      const vendorCancelled = String(actor_type ?? "") === "vendor";
      if (paid && Number.isFinite(buyerId) && buyerId > 0) {
        try {
          if (vendorCancelled || !shipped) {
            const refundNaira = paidParts.totalPaid;
            if (refundNaira > 0) {
              const refundKobo = Math.round(refundNaira * 100);
              const credit = await creditUserWallet(
                buyerId,
                refundKobo,
                `order:${order_id}:cancel-refund`,
                `Refund for cancelled order #${order_id}`,
              );
              const goodsKobo = Math.round(Math.max(0, paidParts.goodsGross) * 100);
              if (goodsKobo > 0) {
                await p.query(
                  `UPDATE escrow_transactions
                   SET amount_refunded_kobo = amount_refunded_kobo + $2,
                       status = 'refunded',
                       refunded_at = NOW(),
                       updated_at = NOW()
                   WHERE order_id = $1
                     AND amount_released_kobo + amount_refunded_kobo + $2 <= amount_held_kobo`,
                  [order_id, goodsKobo],
                );
                await syncOrderEscrowStatus(Number(order_id));
              }
              if (credit.credited) {
                notifyUser(buyerId, "wallet_credited", {
                  balance_kobo: credit.balance_kobo,
                  transactions: credit.transactions ?? [],
                });
                const refundMessage = vendorCancelled
                  ? `${nairaLabel(refundNaira)} was returned to your wallet, including the shipping fee, because the seller cancelled this order.`
                  : `${nairaLabel(refundNaira)} was returned to your wallet, including the shipping fee, because this order was cancelled before shipping.`;
                await createAndEmitNotification({
                  recipientId: buyerId,
                  title: "Order refund",
                  message: refundMessage,
                  sourceType: "order",
                  sourceId: Number(order_id),
                  role: "buyer",
                });
                await pushWalletFcm(buyerId, "Order refund", refundMessage);
              }
            }
          } else if (buyerCancelled && afterShipping && goodsPaid > 0) {
            const goodsKobo = Math.round(goodsPaid * 100);
            const shippingKobo = Math.round(Math.max(0, shippingGross) * 100);
            const credit = await creditUserWallet(
              buyerId,
              goodsKobo,
              `order:${order_id}:cancel-goods-refund`,
              `Item refund for cancelled order #${order_id}`,
            );
            let vendorCredit: Awaited<ReturnType<typeof creditUserWallet>> | null = null;
            // Vendor still earns the full shipping fee; platform keeps any subsidy absorption.
            if (shippingKobo > 0 && Number.isFinite(vendorId) && vendorId > 0) {
              vendorCredit = await creditUserWallet(
                vendorId,
                shippingKobo,
                `order:${order_id}:cancel-shipping-payout`,
                `Shipping fee for cancelled order #${order_id}`,
              );
              if (vendorCredit.credited) {
                await recordEscrowRelease(Number(order_id), shippingKobo);
              }
            }
            await p.query(
              `UPDATE escrow_transactions
               SET amount_refunded_kobo = amount_refunded_kobo + $2,
                   status = 'refunded',
                   refunded_at = NOW(),
                   updated_at = NOW()
               WHERE order_id = $1
                 AND amount_released_kobo + amount_refunded_kobo + $2 <= amount_held_kobo`,
              [order_id, Math.round(Math.max(0, paidParts.goodsGross) * 100)],
            );
            await syncOrderEscrowStatus(Number(order_id));
            if (credit.credited) {
              notifyUser(buyerId, "wallet_credited", {
                balance_kobo: credit.balance_kobo,
                transactions: credit.transactions ?? [],
              });
              const refundMessage = `${nairaLabel(goodsPaid)} was returned to your wallet. The shipping fee stays with the seller because this order was already shipped.`;
              await createAndEmitNotification({
                recipientId: buyerId,
                title: "Order refund",
                message: refundMessage,
                sourceType: "order",
                sourceId: Number(order_id),
                role: "buyer",
              });
              await pushWalletFcm(buyerId, "Order refund", refundMessage);
            }
            if (vendorCredit?.credited) {
              notifyUser(vendorId, "wallet_credited", {
                balance_kobo: vendorCredit.balance_kobo,
                transactions: vendorCredit.transactions ?? [],
              });
              const shippingMessage = `${nairaLabel(shippingGross)} shipping fee for order #${order_id} was added to your wallet because the buyer cancelled after shipping.`;
              await createAndEmitNotification({
                recipientId: vendorId,
                title: "Shipping fee",
                message: shippingMessage,
                sourceType: "order",
                sourceId: Number(order_id),
                role: "vendor",
              });
              await pushWalletFcm(vendorId, "Shipping fee", shippingMessage);
            }
          }
        } catch (refundErr) {
          console.error("[order] cancel wallet refund failed:", refundErr);
        }
      }

      await updateFulfillmentStatus(stage, order_id);

      const metaObj =
        meta && typeof meta === "object"
          ? (meta as Record<string, unknown>)
          : {};
      const cancelReason = String(
        metaObj.reason ?? notes ?? reason ?? "order_cancelled",
      );

      if (actor_type === "customer") {
        const refundAmount = Number(metaObj.refund_amount ?? 0);
        try {
          await createRefund(
            order_id,
            actor_id,
            recipient,
            cancelReason,
            refundAmount,
          );
        } catch (refundErr) {
          console.error("[order] refund record failed:", refundErr);
        }
      }

      const orderPayload = await broadcastOrderUpdate(
        "order_cancelled",
        order_id,
        actor_type,
        actor_id,
        recipient,
      );
      if (typeof ack === "function") {
        ack({
          success: true,
          message: "Order event recorded successfully",
          error: null,
          result: orderPayload.result,
          list: orderPayload.list,
        });
      }
    } else {
      if (typeof ack === "function") {
        ack({
          success: false,
          message: "Failed to record order event",
          error: "No rows inserted",
          result: null,
        });
      }
    }
  } catch (error) {
    console.error("Error handling order acceptance:", error);
    if (typeof ack === "function") {
      ack({
        success: false,
        message: "Error processing order event",
        error: error instanceof Error ? error.message : "Unknown error",
        result: null,
      });
    }
  }
};

/** Remind the vendor every 30 minutes about a paid order they have not accepted yet. */
export async function remindVendorsOfUnacceptedOrders(): Promise<void> {
  const pool = await db();
  const { rows } = await pool.query<{
    id: string | number;
    ownerid: string | number | null;
  }>(
    `SELECT o.id, s.ownerid
     FROM orders o
     LEFT JOIN shops s ON s.id::text = trim(o.shop_id::text)
     WHERE o.fulfillment_status = 'payment_received'
       AND COALESCE(
         (
           SELECT LOWER(COALESCE(e.meta->>'shipping_fee_status', ''))
           FROM order_events e
           WHERE e.order_id = o.id AND e.stage = 'payment_received'
           ORDER BY e.created_at DESC
           LIMIT 1
         ),
         'pending'
       ) <> 'set'
       AND COALESCE(
         (
           SELECT e.created_at FROM order_events e
           WHERE e.order_id = o.id AND e.stage = 'payment_received'
           ORDER BY e.created_at DESC
           LIMIT 1
         ),
         o.created_at
       ) <= NOW() - INTERVAL '30 minutes'
       AND COALESCE(
         (
           SELECT e.created_at FROM order_events e
           WHERE e.order_id = o.id AND e.stage = 'payment_received'
           ORDER BY e.created_at DESC
           LIMIT 1
         ),
         o.created_at
       ) > NOW() - INTERVAL '2 hours'
       AND NOT EXISTS (
         SELECT 1 FROM order_events r
         WHERE r.order_id = o.id
           AND r.stage = 'acceptance_reminder'
           AND r.created_at > NOW() - INTERVAL '30 minutes'
       )`,
  );

  for (const order of rows) {
    try {
      const vendorId = Number(order.ownerid);
      if (!Number.isFinite(vendorId) || vendorId <= 0) continue;

      const inserted = await pool.query(
        `INSERT INTO order_events
           (order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at)
         SELECT $1, 'acceptance_reminder', 'acceptance_reminder', 'system', NULL, 'success', $2, $3::jsonb, NOW()
         WHERE EXISTS (
           SELECT 1 FROM orders WHERE id = $1 AND fulfillment_status = 'payment_received'
         )
         AND NOT EXISTS (
           SELECT 1 FROM order_events
           WHERE order_id = $1
             AND stage = 'acceptance_reminder'
             AND created_at > NOW() - INTERVAL '30 minutes'
         )
         RETURNING id`,
        [
          order.id,
          "Vendor reminded to accept the order",
          JSON.stringify({ reason: "acceptance_reminder" }),
        ],
      );
      if (inserted.rowCount === 0) continue;

      const message = `Order #${order.id} is still waiting for you to accept it. If you do not accept it within 2 hours of payment, it will be cancelled and the buyer will be refunded.`;
      const notificationRole = appRoleToNotificationRole("vendor");
      if (notificationRole) {
        await createAndEmitNotification({
          recipientId: vendorId,
          title: "Order waiting",
          message,
          sourceType: "order",
          sourceId: Number(order.id),
          role: notificationRole,
        });
      }
      const token = await pool.query<{ devicetoken: string | null }>(
        `SELECT devicetoken FROM users WHERE id = $1`,
        [vendorId],
      );
      const deviceToken = token.rows[0]?.devicetoken;
      if (hasDeviceTokens(deviceToken)) {
        await sendFcmForActivities(deviceToken, "Order waiting", message, null, {
          type: "order",
          order_id: order.id,
          role: notificationRole,
        });
      }
    } catch (err) {
      console.error("[order] acceptance reminder failed", order.id, err);
    }
  }
}

/** Cancel paid orders the vendor has not accepted within 2 hours, refund the buyer, and notify both sides. */
export async function expireUnacceptedOrders(): Promise<void> {
  const pool = await db();
  const { rows } = await pool.query<{
    id: string | number;
    customer_id: string | number | null;
    ownerid: string | number | null;
    amount_paid: string | number | null;
    shipping_fee: string | number | null;
    discount_amount: string | number | null;
    shipping_subsidy: string | number | null;
    total_paid: string | number | null;
  }>(
    `SELECT o.id, o.customer_id, s.ownerid, o.amount_paid, o.shipping_fee,
            o.discount_amount, o.shipping_subsidy, o.total_paid
     FROM orders o
     LEFT JOIN shops s ON s.id::text = trim(o.shop_id::text)
     WHERE o.fulfillment_status = 'payment_received'
       AND COALESCE(
         (
           SELECT LOWER(COALESCE(e.meta->>'shipping_fee_status', ''))
           FROM order_events e
           WHERE e.order_id = o.id AND e.stage = 'payment_received'
           ORDER BY e.created_at DESC
           LIMIT 1
         ),
         'pending'
       ) <> 'set'
       AND COALESCE(
         (
           SELECT e.created_at FROM order_events e
           WHERE e.order_id = o.id AND e.stage = 'payment_received'
           ORDER BY e.created_at DESC
           LIMIT 1
         ),
         o.created_at
       ) <= NOW() - INTERVAL '2 hours'`,
  );

  for (const order of rows) {
    try {
      const claimed = await pool.query(
        `UPDATE orders
         SET fulfillment_status = 'order_cancelled', updated_at = NOW()
         WHERE id = $1 AND fulfillment_status = 'payment_received'`,
        [order.id],
      );
      if (claimed.rowCount === 0) continue;

      await pool.query(
        `INSERT INTO order_events
           (order_id, event_type, stage, actor_type, actor_id, outcome, notes, meta, created_at)
         VALUES ($1, 'order_cancelled', 'order_cancelled', 'system', NULL, 'success', $2, $3::jsonb, NOW())`,
        [
          order.id,
          "Vendor did not accept the order within 2 hours",
          JSON.stringify({ reason: "vendor_acceptance_timeout" }),
        ],
      );

      const paidEvent = await pool.query<{ meta: unknown }>(
        `SELECT meta FROM order_events
         WHERE order_id = $1 AND stage = 'payment_received'
         ORDER BY created_at DESC LIMIT 1`,
        [order.id],
      );
      const paidMeta = paidEvent.rows[0]?.meta;
      const paidRecord = paidMeta && typeof paidMeta === "object"
        ? (paidMeta as Record<string, unknown>)
        : {};
      const estimated = Number(paidRecord.estimated_shipping_fee);
      const storedShipping = Number(order.shipping_fee ?? 0);
      const shippingOverride = Math.max(
        Number.isFinite(storedShipping) ? storedShipping : 0,
        Number.isFinite(estimated) ? estimated : 0,
      );
      const paidParts = buyerRefundableAmounts(order, { shippingOverride });
      const refundNaira = paidParts.totalPaid;
      const buyerId = Number(order.customer_id);
      const vendorId = Number(order.ownerid);

      if (refundNaira > 0 && Number.isFinite(buyerId) && buyerId > 0) {
        const credit = await creditUserWallet(
          buyerId,
          Math.round(refundNaira * 100),
          `order:${order.id}:unaccepted-refund`,
          `Refund because order #${order.id} was not accepted within 2 hours`,
        );
        const goodsKobo = Math.round(Math.max(0, paidParts.goodsGross) * 100);
        if (goodsKobo > 0) {
          await pool.query(
            `UPDATE escrow_transactions
             SET amount_refunded_kobo = amount_refunded_kobo + $2,
                 status = 'refunded',
                 refunded_at = NOW(),
                 updated_at = NOW()
             WHERE order_id = $1
               AND amount_released_kobo + amount_refunded_kobo + $2 <= amount_held_kobo`,
            [order.id, goodsKobo],
          );
          await syncOrderEscrowStatus(Number(order.id));
        }
        if (credit.credited) {
          notifyUser(buyerId, "wallet_credited", {
            balance_kobo: credit.balance_kobo,
            transactions: credit.transactions ?? [],
          });
        }
      }

      const refundedLabel = refundNaira > 0 ? nairaLabel(refundNaira) : "";
      const buyerMsg = refundNaira > 0
        ? `The seller did not accept your order within 2 hours, so it was cancelled. ${refundedLabel}, including the shipping fee, was returned to your wallet.`
        : "The seller did not accept your order within 2 hours, so it was cancelled.";
      const vendorMsg = refundNaira > 0
        ? `You did not accept this order within 2 hours, so it was cancelled. The buyer was refunded ${refundedLabel}, including the shipping fee.`
        : "You did not accept this order within 2 hours, so it was cancelled.";

      const { result, vendorList, customerList } = await buildOrderLists(order.id);
      const notifySide = async (userId: number, role: "customer" | "vendor", message: string, list: unknown[]) => {
        if (!Number.isFinite(userId) || userId <= 0) return;
        notifyUser(userId, "order_cancelled", { result, list });
        const notificationRole = appRoleToNotificationRole(role);
        if (notificationRole) {
          await createAndEmitNotification({
            recipientId: userId,
            title: "Order update",
            message,
            sourceType: "order",
            sourceId: Number(order.id),
            role: notificationRole,
          });
        }
        const token = await pool.query<{ devicetoken: string | null }>(
          `SELECT devicetoken FROM users WHERE id = $1`,
          [userId],
        );
        const deviceToken = token.rows[0]?.devicetoken;
        if (hasDeviceTokens(deviceToken)) {
          await sendFcmForActivities(deviceToken, "Order Update", message, null, {
            type: "order",
            order_id: order.id,
            role: notificationRole,
          });
        }
      };

      await notifySide(buyerId, "customer", buyerMsg, customerList);
      await notifySide(vendorId, "vendor", vendorMsg, vendorList);
    } catch (err) {
      console.error("[order] unaccepted timeout failed", order.id, err);
    }
  }
}

async function updateFulfillmentStatus(
  fulfillment_status: unknown,
  order_id: unknown,
) {
  const pool = await db();
  return await pool.query(
    `UPDATE orders SET fulfillment_status = $1 WHERE id = $2`,
    [fulfillment_status, order_id],
  );
}

async function updateShipping(delivery_duration: unknown, order_id: unknown) {
  console.log(order_id);
  const pool = await db();
  return await pool.query(
    `UPDATE orders SET estimated_delivery_date = $1 WHERE id = $2`,
    [delivery_duration, order_id],
  );
}

function phoneDigits(raw: unknown): string {
  return String(raw ?? "").replace(/\D/g, "");
}

function phonesMatch(a: unknown, b: unknown): boolean {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (da.length < 10 || db.length < 10) return false;
  return da.slice(-10) === db.slice(-10);
}

function shippingRequiresLogistics(method: unknown): boolean {
  const key = String(method ?? "").trim();
  return key !== "" && key !== "self_delivery" && key !== "customer_pickup";
}

async function orderIsCustomerPickup(
  pool: Awaited<ReturnType<typeof db>>,
  orderId: unknown,
): Promise<boolean> {
  const { isPickupShippingAddress } = await import("../utils/shippingAddress.js");
  const { rows } = await pool.query<{
    shipping_address: string | null;
    shipping_method: string | null;
    shipping_fee: string | number | null;
  }>(
    `SELECT shipping_address, shipping_method, shipping_fee FROM orders WHERE id = $1 LIMIT 1`,
    [orderId],
  );
  if (!rows[0]) return false;
  if (String(rows[0].shipping_method ?? "").trim() === "customer_pickup") return true;
  if (isPickupShippingAddress(rows[0].shipping_address)) return true;
  // Chat invoices lock fee at pay time; locked ₦0 means buyer chose pickup.
  const { rows: paidRows } = await pool.query<{ meta: unknown }>(
    `SELECT meta FROM order_events
     WHERE order_id = $1 AND stage = 'payment_received'
     ORDER BY id ASC LIMIT 1`,
    [orderId],
  );
  let meta: Record<string, unknown> = {};
  try {
    const raw = paidRows[0]?.meta;
    meta = typeof raw === "string" ? JSON.parse(raw) : ((raw as Record<string, unknown>) ?? {});
  } catch {
    meta = {};
  }
  const feeStatus = String(meta.shipping_fee_status ?? "").trim().toLowerCase();
  const estimated = Number(meta.estimated_shipping_fee);
  const fee = Number(rows[0].shipping_fee);
  if (feeStatus === "set" && Number.isFinite(fee) && fee === 0) return true;
  if (feeStatus === "set" && Number.isFinite(estimated) && estimated === 0) return true;
  return false;
}

async function assertTrackingPhoneNotVendorContact(
  pool: Awaited<ReturnType<typeof db>>,
  orderId: unknown,
  trackingId: unknown,
  shippingMethod: unknown,
) {
  if (!shippingRequiresLogistics(shippingMethod)) return;
  const digits = phoneDigits(trackingId);
  if (digits.length !== 11 || !digits.startsWith("0")) {
    throw new Error("Enter an 11-digit phone number starting with 0.");
  }
  const { rows } = await pool.query<{
    vendor_phone: string | null;
    shop_phone: string | null;
  }>(
    `SELECT u.phone AS vendor_phone, s.contactphone AS shop_phone
     FROM orders o
     INNER JOIN shops s ON s.id::text = trim(o.shop_id::text)
     INNER JOIN users u ON u.id::text = trim(s.ownerid::text)
     WHERE o.id = $1
     LIMIT 1`,
    [orderId],
  );
  const vendorPhone = rows[0]?.vendor_phone;
  const shopPhone = rows[0]?.shop_phone;
  if (phonesMatch(trackingId, vendorPhone) || phonesMatch(trackingId, shopPhone)) {
    throw new Error(
      "Use the logistics provider’s phone number, not your own or your shop contact number.",
    );
  }
}

async function updateShippingMethod(
  shipping_method: unknown,
  tracking_number: unknown,
  logistic_provider: unknown,
  order_id: unknown,
) {
  const pool = await db();
  return await pool.query(
    `UPDATE orders SET shipping_method = $1, tracking_number = $2, logistic_provider = $3 WHERE id = $4`,
    [shipping_method, tracking_number, logistic_provider, order_id],
  );
}

async function resolveOrderRefundTotal(order_id: unknown): Promise<number> {
  const pool = await db();
  const { rows } = await pool.query<{
    total_paid: string;
    amount_paid: string;
  }>(`SELECT total_paid, amount_paid FROM orders WHERE id = $1 LIMIT 1`, [
    order_id,
  ]);
  const row = rows[0];
  if (!row) return 0;
  const total = Number(row.total_paid ?? row.amount_paid ?? 0);
  return Number.isFinite(total) && total >= 0 ? total : 0;
}

async function createRefund(
  order_id: unknown,
  buyer_id: unknown,
  vendor_id: unknown,
  reason: string,
  refund_amount: unknown,
  status = "pending",
) {
  const amount = Number(refund_amount);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Invalid refund amount");
  }

  const trimmedReason = String(reason ?? "").trim() || "order_cancelled";
  const pool = await db();
  const { rows } = await pool.query(
    `
            INSERT INTO refunds (
                order_id,
                customer_id,
                vendor_id,
                reason,
                refund_amount,
                status
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *
        `,
    [order_id, buyer_id, vendor_id, trimmedReason, amount, status],
  );
  return rows[0] ?? null;
}

// export const handleOrderEscrow = async(payload: any) => {

// }

// export const handleOrderRefund = async(payload: any) => {

// }

// export const handleOrderDispute = async(payload: any) => {

// }

// export const handleOrderCancellation = async(payload: any) => {

// }

type AckFn = (response: Record<string, unknown>) => void;

function respond(ack: unknown, payload: Record<string, unknown>): void {
  if (typeof ack === "function") {
    (ack as AckFn)(payload);
  }
}
