import { db } from "../../config/database.js";
import { hasDeviceTokens } from "../userDeviceTokens.js";
import { chatModel } from "../../models/chat.js";
import type { ChatRoomRecord } from "../../models/chat.js";
import { paystack } from "../paystack.js";
import { listCartLinesForUser } from "./cart.js";
import { notifyUser } from "../socketBroadcast.js";
import { createAndEmitNotification } from "../notifications.js";
import { sendFcmForActivities } from "../firebaseConfig.js";
import { GetShopOwnerByShopIdService } from "../business/shop.js";
import { OrderHandler } from "../webhook/paystack.js";
import type { NewOrder } from "../../types/paystack.js";
import { sendNotificationEmail } from "../email.js";
import { emitBuyerPaymentToVendor, emitUnpaidOrderToVendor } from "../../socket/order.js";
import { persistShippingAddress } from "../../utils/shippingAddress.js";
import { createEscrowForOrder } from "../../models/escrow.js";
import { calculateEscrowFee, policy } from "../../utils/escrow.js";
import { notifyTelegramChatRoomCreated } from "../../utils/telegramNotify.js";
import { notifyPaidOrderOnWhatsApp } from "../../whatsapp/paidOrderNotice.js";
import {
  allocateDiscount,
  calculateDiscount,
  calculateFreeShipping,
  getPromotionConfig,
} from "../../config/promotion.js";

function pickNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Distinct shop owner user ids for the current cart. */
async function cartVendorIdsForUser(userId: number): Promise<number[]> {
  const pool = await db();
  const { rows } = await pool.query<{ vid: number }>(
    `SELECT DISTINCT s.ownerid AS vid
     FROM cart_items c
     INNER JOIN inventory i ON i.id = c.inventory_id
     INNER JOIN products p ON p.id = i.product_id
     INNER JOIN shops s ON s.id = p.shop_id
     WHERE c.user_id = $1`,
    [userId]
  );
  const out = rows.map((r) => r.vid).filter((n) => Number.isFinite(n) && n > 0);
  return [...new Set(out)];
}

function formatNaira(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0;
  return `₦${value.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

type UnpaidOrderItem = {
  item_id: string;
  unit: number;
  unit_price: number;
  total: number;
  cart_id?: string | number | null;
};

type UnpaidOrderInput = {
  shop_id: string;
  items: UnpaidOrderItem[];
};

async function notifyVendorOfUnpaidOrder(
  shopId: unknown,
  orderId: unknown,
  itemCount: number,
  goodsTotal: number,
): Promise<void> {
  try {
    const owner = await GetShopOwnerByShopIdService(Number(shopId));
    const vendorId = Number(owner?.id);
    const sourceId = Number(orderId);
    if (!Number.isFinite(vendorId) || vendorId <= 0 || !Number.isFinite(sourceId) || sourceId <= 0) return;

    const count = Math.max(0, Math.round(itemCount));
    const label = count === 1 ? "item" : "items";
    const title = "Unpaid Order";
    const message = `You have a new unpaid order for ${count} ${label} totaling ${formatNaira(goodsTotal)}. Please set the shipping fee based on the buyer’s delivery location so they can proceed to complete payment..`;

    await createAndEmitNotification({
      recipientId: vendorId,
      title,
      message,
      sourceType: "order",
      sourceId,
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
        order_id: sourceId,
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
    await emitUnpaidOrderToVendor(sourceId, vendorId);
  } catch (err) {
    console.error("notifyVendorOfUnpaidOrder failed", err);
  }
}

export async function createUnpaidCheckoutOrders(
  buyerUserId: number,
  shippingAddress: string,
  clientOrders: UnpaidOrderInput[],
  useCart = true,
): Promise<{ order_ids: number[] }> {
  const address = String(shippingAddress ?? "").trim();
  if (!address) throw new Error("Shipping address is required");

  const cartLines = useCart ? await listCartLinesForUser(buyerUserId) : [];
  const grouped = new Map<string, UnpaidOrderItem[]>();

  if (cartLines.length) {
    for (const line of cartLines) {
      const shopId = String(line.shop_id);
      const qty = Number(line.quantity);
      const unitPrice = Number(line.unit_price);
      const items = grouped.get(shopId) ?? [];
      items.push({
        item_id: String(line.product_id),
        unit: qty,
        unit_price: unitPrice,
        total: qty * unitPrice,
        cart_id: line.cart_item_id,
      });
      grouped.set(shopId, items);
    }
  } else {
    for (const order of clientOrders) {
      const shopId = String(order.shop_id ?? "").trim();
      if (!shopId || shopId === "default-shop") continue;
      const items = (order.items ?? []).filter((item) => Number(item.unit) > 0);
      if (items.length) grouped.set(shopId, items);
    }
  }

  if (!grouped.size) throw new Error("Your cart is empty.");

  const reference = `unpaid_${Date.now()}_${buyerUserId}`;
  const orderIds: number[] = [];
  const shopEntries = [...grouped.entries()];
  const subtotals = shopEntries.map(([, items]) =>
    items.reduce((sum, item) => sum + Number(item.total || 0), 0),
  );
  const goodsNaira = subtotals.reduce((sum, n) => sum + n, 0);
  const promo = getPromotionConfig();
  const discountNaira = calculateDiscount(goodsNaira);
  const discountShares = allocateDiscount(subtotals, discountNaira);

  for (let i = 0; i < shopEntries.length; i += 1) {
    const entry = shopEntries[i];
    if (!entry) continue;
    const [shopId, items] = entry;
    const subtotal = subtotals[i] || 0;
    const orderDiscount = Math.max(0, Number(discountShares[i]) || 0);
    const itemCount = items.reduce(
      (sum: number, item: UnpaidOrderItem) => sum + Number(item.unit || 0),
      0,
    );
    const newOrder: NewOrder = {
      customer_id: String(buyerUserId),
      shop_id: shopId,
      amount_paid: subtotal,
      shipping_fee: 0,
      tax: 0,
      charges: 0,
      total_paid: Math.max(0, subtotal - orderDiscount),
      currency: "NGN",
      fulfillment_status: "unpaid",
      escrow_status: "locked",
      payment_status: "unpaid",
      shipping_address: address,
      payment_reference: reference,
      shipping_method: "",
      tracking_number: "",
      discount_amount: orderDiscount,
      promo_name: orderDiscount > 0 ? promo.name : null,
    };
    const orderId = await OrderHandler.newOrder(newOrder);
    try {
      const owner = await GetShopOwnerByShopIdService(Number(shopId));
      await createEscrowForOrder({
        orderId: Number(orderId),
        buyerId: buyerUserId,
        vendorId: Number(owner?.id),
        amountNaira: subtotal,
        goodsNaira: subtotal,
        status: "locked",
      });
    } catch (err) {
      console.error("unpaid checkout escrow row failed", err);
    }
    await OrderHandler.orderEvent({
      order_id: String(orderId),
      event_type: "checkout",
      stage: "unpaid",
      actor_type: "customer",
      actor_id: String(buyerUserId),
      outcome: "success",
      notes: "The buyer has placed an unpaid order and is waiting for you to set the shipping fee..",
      meta: JSON.stringify({}),
    });
    for (const item of items) {
      await OrderHandler.orderedTtem({
        order_id: String(orderId),
        item_id: String(item.item_id),
        units: Number(item.unit),
        unit_price: Number(item.unit_price),
        total_price: Number(item.total),
      });
      if (item.cart_id != null && String(item.cart_id).trim() !== "") {
        await OrderHandler.removeItemFromCart(item.cart_id);
      }
    }
    orderIds.push(Number(orderId));
    await notifyVendorOfUnpaidOrder(shopId, orderId, itemCount, subtotal);
  }

  return { order_ids: orderIds };
}

function newOrderPushBody(itemCount: number, orderTotal: number): string {
  const count = Math.max(0, Math.round(Number(itemCount) || 0));
  const label = count === 1 ? "item" : "items";
  return `You have a new order for ${count} ${label} totaling ${formatNaira(orderTotal)}.`;
}

const VENDOR_PURCHASE_TITLE = "New order";
const VENDOR_PURCHASE_MESSAGE = "A customer just made a purchase from your shop.";
const VENDOR_PURCHASE_FCM_TITLE = "New Order Received";

export async function notifyVendorOfPurchase(
  shopId: unknown,
  orderId: unknown,
  summary?: { itemCount: number; total: number },
): Promise<void> {
  try {
    const sourceId = Number(orderId);
    if (!Number.isFinite(sourceId) || sourceId <= 0) return;
    void notifyPaidOrderOnWhatsApp(sourceId);
    const owner = await GetShopOwnerByShopIdService(Number(shopId));
    const vendorId = Number(owner?.id);
    if (!Number.isFinite(vendorId) || vendorId <= 0) return;

    await emitBuyerPaymentToVendor(sourceId, vendorId);

    const pool = await db();
    const { rows: existing } = await pool.query(
      `SELECT id FROM notifications
       WHERE recipient_id = $1 AND source_type = 'order' AND source_id = $2 AND title = $3
       LIMIT 1`,
      [vendorId, sourceId, VENDOR_PURCHASE_TITLE],
    );
    if (!existing.length) {
      await createAndEmitNotification({
        recipientId: vendorId,
        title: VENDOR_PURCHASE_TITLE,
        message: VENDOR_PURCHASE_MESSAGE,
        sourceType: "order",
        sourceId,
        role: "vendor",
      });
      const { rows } = await pool.query<{ devicetoken: string | null }>(
        `SELECT devicetoken FROM users WHERE id = $1`,
        [vendorId],
      );
      const token = rows[0]?.devicetoken;
      if (hasDeviceTokens(token)) {
        let itemCount = summary?.itemCount;
        let total = summary?.total;
        if (itemCount == null || total == null) {
          const { rows: totals } = await pool.query<{ item_count: number; total: number }>(
            `SELECT COALESCE(SUM(oi.units), 0)::int AS item_count,
                    COALESCE(o.amount_paid, 0) AS total
             FROM orders o
             LEFT JOIN order_items oi ON oi.order_id = o.id
             WHERE o.id = $1
             GROUP BY o.amount_paid`,
            [sourceId],
          );
          itemCount = Number(totals[0]?.item_count ?? 0);
          total = Number(totals[0]?.total ?? 0);
        }
        await sendFcmForActivities(token, VENDOR_PURCHASE_FCM_TITLE, newOrderPushBody(itemCount, total), null, {
          type: "order",
          order_id: sourceId,
          role: "vendor",
        });
      }
    }
  } catch (err) {
    console.error("notifyVendorOfPurchase failed", err);
  }
}

async function notifyChatRecipient(
  recipientId: unknown,
  orderId: unknown,
  role: "buyer" | "vendor",
): Promise<void> {
  try {
    const userId = Number(recipientId);
    const sourceId = Number(orderId);
    if (!Number.isFinite(userId) || userId <= 0 || !Number.isFinite(sourceId) || sourceId <= 0) return;
    const title = "New chat";
    const message = "A new chat was opened for your order.";
    await createAndEmitNotification({
      recipientId: userId,
      title,
      message,
      sourceType: "chat",
      sourceId,
      role,
    });
    const { rows } = await (await db()).query<{ devicetoken: string | null }>(
      `SELECT devicetoken FROM users WHERE id = $1`,
      [userId],
    );
    const token = rows[0]?.devicetoken;
    if (!hasDeviceTokens(token)) return;
    await sendFcmForActivities(
      token,
      "New Chat Started",
      "A new chat has been started regarding your order. Open DeeDyte to view the conversation.",
      null,
      {
        type: "order",
        order_id: sourceId,
        role,
      },
    );
  } catch (err) {
    console.error("notifyChatRecipient failed", err);
  }
}

async function clearCartForUser(userId: number): Promise<void> {
  await (await db()).query(`DELETE FROM cart_items WHERE user_id = $1`, [userId]);
}

async function createCheckoutRoomsForOrderRows(
  buyerUserId: number,
  orderRows: Array<{ id?: unknown; shop_id?: unknown }>,
  txnId: number,
  dedupeOnly = false
): Promise<CheckoutConfirmRoomEntry[]> {
  const results: CheckoutConfirmRoomEntry[] = [];

  for (const orderRow of orderRows) {
    const shopId = Number(orderRow.shop_id ?? 0);
    if (!shopId) continue;

    const vid = (await GetShopOwnerByShopIdService(shopId)).id;
    const roomOrderId = Number(orderRow.id ?? txnId);
    const existingId =
      (await chatModel.findRoomForOrderAndUsers(roomOrderId, buyerUserId, vid)) ||
      (await chatModel.findRoomForOrderAndUsers(txnId, buyerUserId, vid));

    if (existingId) {
      const room = await chatModel.getRoomById(existingId);
      if (!room) throw new Error("Chat room not found");
      results.push({ room, existing: true, vendor_user_id: vid as any });
      const payload = { room, existing: true };
      notifyUser(buyerUserId, "room_created", payload);
      notifyUser(vid as any, "room_created", payload);
      continue;
    }

    if (dedupeOnly) continue;

    const room = await chatModel.createRoom({
      order_id: roomOrderId,
      initiator: buyerUserId,
      participants: [
        { user_id: buyerUserId, role: "buyer" },
        { user_id: vid, role: "seller" },
      ],
    });

    results.push({ room, existing: false, vendor_user_id: vid as any });
    const payload = { room, existing: false };
    notifyUser(buyerUserId, "room_created", payload);
    notifyUser(vid as any, "room_created", payload);
    notifyTelegramChatRoomCreated({
      roomId: room.id,
      initiatorId: buyerUserId,
      recipientId: Number(vid) || null,
      shopId: Number(shopId) > 0 ? Number(shopId) : null,
      orderId: roomOrderId,
      source: "checkout:paid_order_room",
    });
    void notifyChatRecipient(vid, roomOrderId, "vendor");
  }

  return results;
}

export async function ensurePaidOrderChatRoom(
  buyerUserId: number,
  orderId: number,
  shopId: unknown,
): Promise<CheckoutConfirmRoomEntry[]> {
  return createCheckoutRoomsForOrderRows(
    buyerUserId,
    [{ id: orderId, shop_id: shopId }],
    orderId,
    false,
  );
}

function metadataOrdersFromVerifyData(data: Record<string, unknown>): Array<{
  shop_id: number | null;
  subtotal: number;
  shipping_fee: number;
  shipping_fee_fixed: boolean;
  chat_room_id: string;
  items: Array<Record<string, unknown>>;
}> {
  const meta = data.metadata && typeof data.metadata === "object"
    ? (data.metadata as Record<string, unknown>)
    : {};
  let rawOrders: unknown = meta.orders;
  if (typeof rawOrders === "string" && rawOrders.trim()) {
    try {
      rawOrders = JSON.parse(rawOrders);
    } catch {
      rawOrders = [];
    }
  }
  const orderList = Array.isArray(rawOrders) ? rawOrders : [];

  return orderList
    .filter((order): order is Record<string, unknown> => !!order && typeof order === "object")
    .map((order) => {
      const items = Array.isArray(order.items) ? order.items.filter((item): item is Record<string, unknown> => !!item && typeof item === "object") : [];
      const subtotal = items.reduce((sum, item) => {
        const qty = Number(item.unit ?? item.quantity ?? 0);
        const unitPrice = Number(item.unit_price ?? item.total ?? 0);
        const total = Number(item.total ?? (qty * unitPrice));
        return sum + (Number.isFinite(total) ? total : 0);
      }, 0);
      const parsedSubtotal = Number(order.subtotal ?? subtotal);
      const shippingFee = Number(order.shipping_fee ?? 0);
      const shopId = Number(order.shop_id ?? 0);
      return {
        shop_id: Number.isFinite(shopId) && shopId > 0 ? shopId : null,
        subtotal: Number.isFinite(parsedSubtotal) ? parsedSubtotal : subtotal,
        shipping_fee: Number.isFinite(shippingFee) ? shippingFee : 0,
        // Chat invoices lock the fee even when pickup sets it to 0.
        shipping_fee_fixed: order.shipping_fee_fixed === true && Number.isFinite(shippingFee) && shippingFee >= 0,
        chat_room_id: String(order.chat_room_id ?? "").trim(),
        items,
      };
    });
}

export type CheckoutConfirmRoomEntry = {
  room: ChatRoomRecord;
  existing: boolean;
  vendor_user_id: number;
};

export type CheckoutConfirmResult = {
  rooms: CheckoutConfirmRoomEntry[];
  transaction_id: number;
};

async function roomsToEntriesForBuyer(
  buyerUserId: number,
  rooms: ChatRoomRecord[]
): Promise<CheckoutConfirmRoomEntry[]> {
  const out: CheckoutConfirmRoomEntry[] = [];
  for (const room of rooms) {
    const others = await chatModel.otherParticipantIds(room.id, buyerUserId);
    const vendor_user_id = others[0] ?? 0;
    out.push({ room, existing: true, vendor_user_id });
  }
  return out;
}

/**
 * After successful Paystack payment: verify charge, validate amount vs cart + shipping,
 * create one buyer↔vendor chat room per shop in the cart (same order_id = Paystack txn id),
 * clear cart once.
 * Idempotent: replay with empty cart returns existing rooms for this transaction.
 */
export async function confirmCartCheckoutAndCreateChatRoom(
  buyerUserId: number,
  reference: string,
  shippingNaira: number
): Promise<CheckoutConfirmResult> {
  const ref = String(reference ?? "").trim();
  if (!ref) throw new Error("reference is required");

  const verifyRaw = await paystack.verifyTransaction(ref);
  const ok = verifyRaw.status === true;
  if (!ok) {
    throw new Error(String(verifyRaw.message ?? "Paystack verification failed"));
  }
  const data = verifyRaw.data && typeof verifyRaw.data === "object" ? verifyRaw.data : {};
  const d = data as Record<string, unknown>;
  const status = String(d.status ?? "").toLowerCase();
  if (status !== "success") {
    throw new Error(`Payment not successful (status=${d.status ?? "unknown"})`);
  }

  const txnId = pickNumber(d.id);
  if (txnId === null || txnId <= 0) {
    throw new Error("Invalid Paystack transaction id");
  }

  const amountKobo = pickNumber(d.amount);
  if (amountKobo === null || amountKobo <= 0) {
    throw new Error("Invalid Paystack amount");
  }

  const lines = await listCartLinesForUser(buyerUserId);
  const ship = Math.max(0, Number(shippingNaira) || 0);
  const metadataOrders = metadataOrdersFromVerifyData(d);

  let goodsNaira = 0;
  for (const line of lines) {
    goodsNaira += Number(line.quantity) * Number(line.unit_price);
  }
  const escrowFromCart = goodsNaira > 0
    ? calculateEscrowFee(Math.round(goodsNaira * 100), policy) / 100
    : 0;
  const subtotalNaira = goodsNaira + escrowFromCart;

  if (!lines.length) {
    const existing = await chatModel.listRoomsForUserByOrderId(buyerUserId, txnId);
    if (existing.length) {
      const rooms = await roomsToEntriesForBuyer(buyerUserId, existing);
      return { rooms, transaction_id: txnId };
    }

    const pool = await db();
    const { rows: ordersByReference } = await pool.query(
      `SELECT * FROM orders WHERE payment_reference = $1`,
      [reference]
    );

    console.log("ordersByReference: ", ordersByReference)

    if (ordersByReference.length) {
        const rooms = await createCheckoutRoomsForOrderRows(buyerUserId, ordersByReference, txnId, false);
        for (const order of ordersByReference) {
          await notifyVendorOfPurchase(order.shop_id, order.id);
        }
      if (rooms.length) {
        await clearCartForUser(buyerUserId);
        return { rooms, transaction_id: txnId };
      }
    }

    if (metadataOrders.length) {
      const goodsNaira = metadataOrders.reduce((sum, order) => {
        const itemsTotal = order.items.reduce((innerSum, item) => {
          const qty = Number(item.unit ?? item.quantity ?? 0);
          const unitPrice = Number(item.unit_price ?? 0);
          const total = Number(item.total ?? (qty * unitPrice));
          return innerSum + (Number.isFinite(total) ? total : 0);
        }, 0);
        return sum + Math.max(0, Number(order.subtotal ?? itemsTotal));
      }, 0);
      const metadataShip = metadataOrders.reduce(
        (sum, order) => sum + Math.max(0, Number(order.shipping_fee ?? 0)),
        0,
      );
      const shippingNaira = metadataShip > 0 ? metadataShip : ship;
      const escrowNaira = goodsNaira > 0
        ? calculateEscrowFee(Math.round(goodsNaira * 100), policy) / 100
        : 0;
      const promo = getPromotionConfig();
      const discountNaira = calculateDiscount(goodsNaira);
      const discountShares = allocateDiscount(
        metadataOrders.map((order) => Math.max(0, Number(order.subtotal) || 0)),
        discountNaira,
      );
      const freeShip = calculateFreeShipping({
        subtotal: goodsNaira,
        shippingFee: shippingNaira,
      });
      const shippingSubsidyShares = allocateDiscount(
        metadataOrders.map((order) => Math.max(0, Number(order.shipping_fee) || 0)),
        freeShip.shippingSubsidy,
      );
      const expectedKobo = Math.round(
        (goodsNaira - discountNaira + freeShip.customerShippingFee + escrowNaira) * 100,
      );
      if (Math.abs(amountKobo - expectedKobo) <= 150) {
        const meta = d.metadata && typeof d.metadata === "object"
          ? (d.metadata as Record<string, unknown>)
          : {};
        const address = persistShippingAddress(meta.shipping_address);
        for (let oi = 0; oi < metadataOrders.length; oi += 1) {
          const order = metadataOrders[oi];
          if (!order) continue;
          const orderDiscount = Math.max(0, Number(discountShares[oi]) || 0);
          const orderShipSubsidy = order.shipping_fee_fixed
            ? Math.max(0, Number(shippingSubsidyShares[oi]) || 0)
            : 0;
          const buyerGoods = Math.max(0, Number(order.subtotal) - orderDiscount);
          const storedShip = order.shipping_fee_fixed ? Number(order.shipping_fee) || 0 : 0;
          const buyerShipping = Math.max(0, storedShip - orderShipSubsidy);
          const newOrder: NewOrder = {
            customer_id: String(buyerUserId),
            shop_id: String(order.shop_id ?? 0),
            amount_paid: order.subtotal,
            shipping_fee: storedShip,
            tax: 0,
            charges: 0,
            total_paid: buyerGoods + buyerShipping,
            currency: "NGN",
            fulfillment_status: "payment_received",
            escrow_status: "held",
            payment_status: "success",
            shipping_address: address,
            payment_reference: ref,
            shipping_method: String(meta.delivery_location ?? ""),
            tracking_number: "",
            discount_amount: orderDiscount,
            promo_name: orderDiscount > 0 ? promo.name : null,
            shipping_subsidy: orderShipSubsidy,
          };
          const orderId = await OrderHandler.newOrder(newOrder);
          try {
            const owner = await GetShopOwnerByShopIdService(Number(order.shop_id));
            await createEscrowForOrder({
              orderId: Number(orderId),
              buyerId: buyerUserId,
              vendorId: Number(owner?.id),
              amountNaira: Number(order.subtotal) + Number(order.shipping_fee),
              goodsNaira: Number(order.subtotal),
              status: "held",
            });
          } catch (err) {
            console.error("checkout escrow row failed", err);
          }
          const itemCount = order.items.reduce((sum, item) => {
            const qty = Number(item.unit ?? item.quantity ?? 0);
            return sum + (Number.isFinite(qty) && qty > 0 ? qty : 0);
          }, 0);
          for (const item of order.items) {
            const qty = Number(item.unit ?? item.quantity ?? 0);
            const unitPrice = Number(item.unit_price ?? 0);
            const total = Number(item.total ?? (qty * unitPrice));
            await OrderHandler.orderedTtem({
              order_id: String(orderId),
              item_id: String(item.item_id ?? item.product_id ?? ""),
              units: qty,
              unit_price: unitPrice,
              total_price: Number.isFinite(total) ? total : 0,
            });
            const cartId = item.cart_id;
            if (cartId != null && String(cartId).trim() !== "") {
              await OrderHandler.removeItemFromCart(cartId as string | number);
            }
          }
          await notifyVendorOfPurchase(order.shop_id, orderId, {
            itemCount: itemCount || order.items.length,
            total: Number(order.subtotal ?? 0),
          });
          await OrderHandler.orderEvent({
            order_id: String(orderId),
            event_type: "payment",
            stage: "payment_received",
            actor_type: "customer",
            actor_id: String(buyerUserId),
            outcome: "success",
            notes: `Payment received via Paystack - Reference: ${ref}`,
            meta: JSON.stringify({
              paystack_charge_id: txnId,
              shipping_fee_status: order.shipping_fee_fixed ? "set" : "pending",
              estimated_shipping_fee: Number(order.shipping_fee ?? 0),
            }),
          });
          if (order.shipping_fee_fixed) {
            const { autoAcceptInvoicePaidOrder } = await import(
              "../orders/autoAcceptInvoiceOrder.js"
            );
            await autoAcceptInvoicePaidOrder({
              orderId,
              customerId: buyerUserId,
              shippingFeeFixed: true,
            });
          }
        }

        const { rows: created } = await (await db()).query(
          `SELECT * FROM orders WHERE payment_reference = $1`,
          [ref],
        );
        const chatInvoiceShops = new Set(
          metadataOrders.filter((order) => order.chat_room_id).map((order) => String(order.shop_id)),
        );
        const needsRoom = created.filter((row) => !chatInvoiceShops.has(String(row.shop_id)));
        const rooms = await createCheckoutRoomsForOrderRows(buyerUserId, needsRoom, txnId, false);
        if (rooms.length || needsRoom.length < created.length) {
          return { rooms, transaction_id: txnId };
        }
      }
    }

    throw new Error("Cart is empty; cannot finalize checkout");
  }

  const cartDiscount = calculateDiscount(goodsNaira);
  const freeShip = calculateFreeShipping({ subtotal: goodsNaira, shippingFee: ship });
  const expectedKobo = Math.round(
    (subtotalNaira - cartDiscount + freeShip.customerShippingFee) * 100,
  );
  const tolerance = 150;
  if (Math.abs(amountKobo - expectedKobo) > tolerance) {
    throw new Error("Paid amount does not match cart total. Refresh and contact support.");
  }

  const vendorIds = await cartVendorIdsForUser(buyerUserId);
  if (!vendorIds.length) {
    throw new Error("Could not resolve seller for this cart");
  }

  const pool = await db();

  const { rows: orders } = await pool.query(
    `SELECT * FROM orders WHERE payment_reference = $1`,
    [reference]
  );

  const results = await createCheckoutRoomsForOrderRows(
    buyerUserId,
    orders,
    txnId,
    false
  );
  for (const order of orders) {
    await notifyVendorOfPurchase(order.shop_id, order.id);
  }

  await clearCartForUser(buyerUserId);

  return { rooms: results, transaction_id: txnId };
}
