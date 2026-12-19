import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth.js";
import { db } from "../../config/database.js";
import { ordersTransformer } from "../../transformers/buyer/orders.js";
import { orderTransformer } from "../../transformers/buyer/order.js";
import { createAndEmitNotification } from "../../services/notifications.js";
import { sendFcmForActivities } from "../../services/firebaseConfig.js";
import { hasDeviceTokens } from "../../services/userDeviceTokens.js";
import { GetShopOwnerByShopIdService } from "../../services/business/shop.js";
import { sendNotificationEmail } from "../../services/email.js";
import { emitBuyerPaymentToVendor } from "../../socket/order.js";
import { ensurePaidOrderChatRoom } from "../../services/buyer/checkoutConfirm.js";
import { recordPlatformPromoAbsorptionForOrder } from "../../services/platformPromoAbsorption.js";
import { notifyPaidOrderOnWhatsApp } from "../../whatsapp/paidOrderNotice.js";

async function notifyVendorOfBuyerPayment(
  shopId: unknown,
  orderId: number,
  customerId: unknown,
  paymentReference: string,
): Promise<void> {
  try {
    const owner = await GetShopOwnerByShopIdService(Number(shopId));
    const vendorId = Number(owner?.id);
    if (!Number.isFinite(vendorId) || vendorId <= 0) return;

    const pool = await db();
    const { rows: buyerRows } = await pool.query<{ fname: string | null; lname: string | null }>(
      `SELECT fname, lname FROM users WHERE id = $1`,
      [customerId],
    );
    const buyer = {
      name: [buyerRows[0]?.fname, buyerRows[0]?.lname].filter(Boolean).join(" ").trim() || "A buyer",
    };

    const { rows: paidOrders } = await pool.query<{ id: number; total_paid: string | number }>(
      `SELECT id, total_paid
       FROM orders
       WHERE shop_id = $1 AND payment_reference = $2
       ORDER BY id`,
      [String(shopId), paymentReference],
    );
    const orders = paidOrders.length ? paidOrders : [{ id: orderId, total_paid: 0 }];
    const orderTotal = orders
      .reduce((sum, order) => sum + Number(order.total_paid || 0), 0)
      .toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const title = "Payment Received";
    const message = `${buyer.name} has successfully paid ₦${orderTotal} for order(s) ${orders.map(o => `#${o.id}`).join(", ")}. You can now begin processing the order(s).`;

    await createAndEmitNotification({
      recipientId: vendorId,
      title,
      message,
      sourceType: "order",
      sourceId: orderId,
      role: "vendor",
    });
    await emitBuyerPaymentToVendor(orderId, vendorId);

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

    const buyerTitle = "Payment Successful";
    const buyerMessage = `Your payment of ₦${orderTotal} for order(s) ${orders.map((o) => `#${o.id}`).join(", ")} was successful. The seller can now start processing your order.`;
    for (const paid of orders) {
      void notifyPaidOrderOnWhatsApp(paid.id);
    }

    const buyerUserId = Number(customerId);
    if (Number.isFinite(buyerUserId) && buyerUserId > 0) {
      await createAndEmitNotification({
        recipientId: buyerUserId,
        title: buyerTitle,
        message: buyerMessage,
        sourceType: "order",
        sourceId: orderId,
        role: "buyer",
      });
      const { rows: buyerContact } = await pool.query<{ devicetoken: string | null; email: string | null; fname: string | null }>(
        `SELECT devicetoken, email, fname FROM users WHERE id = $1`,
        [buyerUserId],
      );
      const buyerToken = buyerContact[0]?.devicetoken;
      if (hasDeviceTokens(buyerToken)) {
        await sendFcmForActivities(buyerToken, buyerTitle, buyerMessage, null, {
          type: "order",
          order_id: orderId,
          role: "buyer",
        });
      }
      const buyerEmail = String(buyerContact[0]?.email ?? "").trim();
      if (buyerEmail) {
        await sendNotificationEmail(buyerEmail, {
          fname: String(buyerContact[0]?.fname ?? buyer.name ?? "there"),
          title: buyerTitle,
          message: buyerMessage,
        });
      }
    }
  } catch (err) {
    console.error("notifyVendorOfBuyerPayment failed", err);
  }
}

export async function GetBuyerAwaitingShippingQuoteController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const productId = String(req.params.productId ?? "").trim();
    if (!productId) {
      res.status(400).json({ error: "productId is required" });
      return;
    }
    const pool = await db();
    const { rows } = await pool.query<{ id: number; fulfillment_status: string; payment_status: string }>(
      `SELECT o.id, o.fulfillment_status, o.payment_status
       FROM orders o
       INNER JOIN order_items oi ON oi.order_id::text = o.id::text
       WHERE o.customer_id = $1
         AND oi.item_id = $2
         AND (
           LOWER(COALESCE(o.fulfillment_status, '')) = 'unpaid'
           OR (
             LOWER(COALESCE(o.fulfillment_status, '')) = 'order_accepted'
             AND LOWER(COALESCE(o.payment_status, '')) = 'unpaid'
           )
         )
       ORDER BY o.id DESC
       LIMIT 1`,
      [String(userId), productId],
    );
    const row = rows[0];
    const fulfillment = String(row?.fulfillment_status ?? "").toLowerCase();
    const payment = String(row?.payment_status ?? "").toLowerCase();
    res.status(200).json({
      awaiting: fulfillment === "unpaid",
      readyToPay: fulfillment === "order_accepted" && payment === "unpaid",
      orderId: row?.id ?? null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function PostBuyerPayAcceptedOrderController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = Number(req.user?.id);
    if (!Number.isFinite(userId) || userId <= 0) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const orderId = Number(req.params.orderId);
    const reference =
      String((req.body as { reference?: unknown })?.reference ?? "").trim() ||
      `wallet_order_${orderId}_${Date.now()}`;
    if (!Number.isFinite(orderId) || orderId <= 0) {
      res.status(400).json({ error: "orderId is required" });
      return;
    }

    const pool = await db();
    const { rows } = await pool.query<{
      customer_id: string;
      shop_id: string;
      total_paid: string;
      payment_status: string;
      fulfillment_status: string;
      payment_reference: string | null;
    }>(
      `SELECT customer_id, shop_id, total_paid, payment_status, fulfillment_status, payment_reference
       FROM orders WHERE id = $1`,
      [orderId],
    );
    const order = rows[0];
    if (!order || String(order.customer_id) !== String(userId)) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    if (String(order.payment_status).toLowerCase() === "success" || String(order.payment_status).toLowerCase() === "paid") {
      const detail = await orderTransformer(String(orderId));
      res.status(200).json({ ok: true, order: detail, reference: order.payment_reference || reference });
      return;
    }
    if (String(order.payment_status).toLowerCase() !== "unpaid" || String(order.fulfillment_status) !== "order_accepted") {
      res.status(400).json({ error: "This order is not waiting for payment." });
      return;
    }

    const amountKobo = Math.round(Number(order.total_paid) * 100);
    if (!Number.isFinite(amountKobo) || amountKobo <= 0) {
      res.status(400).json({ error: "This order does not have an amount to pay." });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query<{ id: string; balance_kobo: string }>(
        `SELECT id, balance_kobo FROM wallets WHERE user_id = $1 FOR UPDATE`,
        [userId],
      );
      const wallet = locked.rows[0];
      if (!wallet) {
        throw Object.assign(new Error("Wallet not found."), { status: 404 });
      }
      if (Number(wallet.balance_kobo) < amountKobo) {
        throw Object.assign(new Error("Wallet balance is not enough to pay for this order."), { status: 400 });
      }
      await client.query(
        `UPDATE wallets SET balance_kobo = balance_kobo - $2, updated_at = NOW() WHERE id = $1`,
        [wallet.id, amountKobo],
      );
      await client.query(
        `INSERT INTO wallet_transactions (wallet_id, type, amount_kobo, reference, status, description)
         VALUES ($1, 'payment', $2, $3, 'success', $4)`,
        [wallet.id, amountKobo, reference, `Order #${orderId} payment`],
      );
      await client.query(
        `UPDATE orders
         SET payment_status = 'success', payment_reference = $2, updated_at = NOW()
         WHERE id = $1 AND payment_status = 'unpaid'`,
        [orderId, reference],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      const status = Number((err as { status?: number }).status) || 400;
      const message = err instanceof Error ? err.message : "Could not debit wallet";
      if (String(message).toLowerCase().includes("duplicate") || String((err as { code?: string }).code) === "23505") {
        const detail = await orderTransformer(String(orderId));
        res.status(200).json({ ok: true, order: detail, reference });
        return;
      }
      res.status(status).json({ error: message });
      return;
    } finally {
      client.release();
    }

    await ensurePaidOrderChatRoom(userId, orderId, order.shop_id);
    try {
      await recordPlatformPromoAbsorptionForOrder(orderId);
    } catch (err) {
      console.error("platform promo absorption record failed", err);
    }
    const detail = await orderTransformer(String(orderId));
    res.status(200).json({ ok: true, order: detail, reference });
    void notifyVendorOfBuyerPayment(order.shop_id, orderId, order.customer_id, reference);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function GetBuyerOrdersController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const orders = await ordersTransformer(userId);
    res.status(200).json({ orders });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function GetBuyerOrderByIdController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const orderId = req.params.orderId;
    let order = await orderTransformer(orderId);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const payment = String(order.order?.payment_status ?? "").toLowerCase();
    const paid = payment === "success" || payment === "paid";
    if (paid && !order.room?.id && String(order.order?.customer_id) === String(userId)) {
      await ensurePaidOrderChatRoom(Number(userId), Number(orderId), order.order?.shop_id);
      order = await orderTransformer(orderId);
    }
    res.status(200).json({ order });
  } catch (err) {
    console.log("err:", err)
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * GET /orders/by-reference/:reference
 * Resolves the order id for a payment reference when the caller is the buyer or the shop owner.
 */
export async function GetOrderIdByReferenceController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = Number(req.user?.id);
    const reference = String(req.params.reference ?? "").trim();
    if (!Number.isFinite(userId) || userId <= 0) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (!reference) {
      res.status(400).json({ error: "reference is required" });
      return;
    }
    const pool = await db();
    const { rows } = await pool.query<{ id: number }>(
      `SELECT o.id
       FROM orders o
       LEFT JOIN shops s ON s.id::text = o.shop_id
       WHERE o.payment_reference = $1
         AND (o.customer_id = $2 OR s.ownerid = $3)
       ORDER BY o.id ASC
       LIMIT 1`,
      [reference, String(userId), userId],
    );
    if (!rows[0]) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    res.status(200).json({ order_id: rows[0].id });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
}
