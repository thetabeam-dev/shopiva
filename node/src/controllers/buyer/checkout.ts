import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth.js";
import { confirmCartCheckoutAndCreateChatRoom, createUnpaidCheckoutOrders } from "../../services/buyer/checkoutConfirm.js";
import { persistShippingAddress } from "../../utils/shippingAddress.js";
import { checkoutBuyerId, checkoutWalletAccount, checkoutWalletBalance } from "../../services/checkoutWallet.js";
import { CompleteCheckoutController } from "../webhooks/paystack.js";
import { consumeCheckoutLink, isCheckoutLinkCode } from "../../whatsapp/checkoutLink.js";

type UnpaidClientItem = {
  item_id?: unknown;
  unit?: unknown;
  unit_price?: unknown;
  total?: unknown;
  cart_id?: unknown;
};

/**
 * POST /buyer/checkout/unpaid-order
 * Creates an unpaid order so the vendor can set a shipping quote.
 */
export async function PostBuyerUnpaidOrderController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const body = (req.body ?? {}) as {
      shipping_address?: unknown;
      use_cart?: unknown;
      orders?: Array<{ shop_id?: unknown; items?: UnpaidClientItem[] }>;
    };
    const orders = Array.isArray(body.orders)
      ? body.orders.map((order) => ({
          shop_id: String(order.shop_id ?? ""),
          items: Array.isArray(order.items)
            ? order.items.map((item) => ({
                item_id: String(item.item_id ?? ""),
                unit: Number(item.unit ?? 0),
                unit_price: Number(item.unit_price ?? 0),
                total: Number(item.total ?? 0),
                cart_id:
                  typeof item.cart_id === "number" && Number.isFinite(item.cart_id)
                    ? item.cart_id
                    : typeof item.cart_id === "string" && item.cart_id.trim()
                      ? item.cart_id.trim()
                      : null,
              }))
            : [],
        }))
      : [];
    const result = await createUnpaidCheckoutOrders(
      userId,
      persistShippingAddress(body.shipping_address),
      orders,
      body.use_cart !== false,
    );
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    console.log(err);
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * POST /buyer/checkout/confirm-payment
 * Body: { reference: string, shipping_naira?: number }
 * Verifies Paystack, creates chat room buyer↔vendor, clears cart.
 */
export async function PostBuyerCheckoutConfirmPaymentController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const body = (req.body ?? {}) as { reference?: unknown; shipping_naira?: unknown };
    const reference = String(body.reference ?? "").trim();
    const shippingNaira = body.shipping_naira != null ? Number(body.shipping_naira) : 0;

    if (!reference) {
      res.status(400).json({ error: "reference is required" });
      return;
    }
    const result = await confirmCartCheckoutAndCreateChatRoom(userId, reference, shippingNaira);
    const first = result.rooms[0];
    res.status(200).json({
      ok: true,
      multi_shop: result.rooms.length > 1,
      rooms: result.rooms,
      transaction_id: result.transaction_id,
      room: first?.room,
      existing: first?.existing,
      vendor_user_id: first?.vendor_user_id,
    });
  } catch (err) {
    console.log(err);
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

/** POST /buyer/checkout/wallet — returning or new buyer wallet account for a transfer. */
export async function PostCheckoutWalletController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const account = await checkoutWalletAccount({
      fname: String(body.fname ?? ""),
      lname: String(body.lname ?? ""),
      email: String(body.email ?? ""),
      phone: String(body.phone ?? ""),
    });
    res.status(200).json({ ok: true, wallet: account });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Could not open the wallet." });
  }
}

/** POST /buyer/checkout/wallet/status — balance after a transfer to the checkout account. */
export async function PostCheckoutWalletStatusController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const balance = await checkoutWalletBalance(String(body.email ?? ""), String(body.phone ?? ""));
    res.status(200).json({ ok: true, balanceNaira: balance });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Could not check the wallet." });
  }
}

/**
 * POST /buyer/checkout/wallet/complete
 * Runs the same wallet debit and order creation as POST /buyer/checkout/complete.
 */
export async function PostCheckoutWalletCompleteController(req: AuthRequest, res: Response): Promise<void> {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const userId = await checkoutBuyerId(String(body.email ?? ""), String(body.phone ?? ""));
    req.user = { id: userId } as AuthRequest["user"];
    req.body = { ...body, customer_id: String(userId) };
    const cid = String(body.cid ?? "").trim();
    const sendJson = res.json.bind(res);
    res.json = ((payload: unknown) => {
      const paid = res.statusCode < 400
        && payload
        && typeof payload === "object"
        && (payload as { success?: unknown }).success !== false;
      if (!paid || !isCheckoutLinkCode(cid)) return sendJson(payload);
      void consumeCheckoutLink(cid)
        .catch((error) => {
          console.error(JSON.stringify({
            event: "whatsapp.checkout_link_expire_failed",
            error: error instanceof Error ? error.message : "expire failed",
          }));
        })
        .finally(() => {
          sendJson(payload);
        });
      return res;
    }) as typeof res.json;
    await CompleteCheckoutController(req, res);
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Could not complete checkout." });
  }
}
