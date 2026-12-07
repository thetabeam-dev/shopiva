import { db } from "../../config/database.js";

export const orderTransformer = async (
    // userId: any,
    // shopId: any,
    orderId: any,
    // orderRef: any
) => {

    const pool = await db();
    let customerId;
    let shopId;
    let orderRef;

    const { rows: [orderRow] } = await pool.query(
        `SELECT * FROM orders WHERE id = $1`,
        [orderId]
    );
    let feeKobo = 0;
    try {
        const { rows: [escrowRow] } = await pool.query(
            `SELECT fee_kobo FROM escrow_transactions WHERE order_id = $1 LIMIT 1`,
            [orderId]
        );
        feeKobo = Number(escrowRow?.fee_kobo ?? 0);
    } catch {
        feeKobo = 0;
    }
    const order = orderRow
        ? { ...orderRow, escrow_fee: Number.isFinite(feeKobo) ? feeKobo / 100 : 0 }
        : orderRow;

    let { rows: [room] } = await pool.query(
        `SELECT * 
         FROM chat_rooms
         WHERE order_id = $1`,
        [orderId]
    );
    const paymentRef = String(orderRow.payment_reference ?? "");
    if (paymentRef) {
        const { rows: [invoiceRoom] } = await pool.query(
            `SELECT cr.*, m.content AS paid_content
             FROM chat_messages m
             JOIN chat_rooms cr ON cr.id = m.room_id
             WHERE m.type = 'system'
               AND position($1 in m.content) > 0
             ORDER BY m.created_at DESC
             LIMIT 1`,
            [`"reference":${JSON.stringify(paymentRef)}`]
        );
        if (invoiceRoom) {
            const { paid_content: paidContent, ...roomRow } = invoiceRoom;
            room = roomRow;
            try {
                const paidCard = JSON.parse(String(paidContent ?? "{}"));
                const { rows: [invoiceMsg] } = await pool.query(
                    `SELECT content FROM chat_messages WHERE id = $1`,
                    [String(paidCard.invoiceMessageId ?? "")]
                );
                const invoiceCard = invoiceMsg ? JSON.parse(String(invoiceMsg.content)) : {};
                if (!order.estimated_delivery_date) {
                    const deliveryKey = String(invoiceCard.deliveryTimeKey ?? "").trim();
                    if (/^\d+_hrs$/.test(deliveryKey)) {
                        await pool.query(
                            `UPDATE orders SET estimated_delivery_date = $1 WHERE id = $2 AND estimated_delivery_date IS NULL`,
                            [deliveryKey, orderId]
                        );
                        order.estimated_delivery_date = deliveryKey;
                    }
                }
                const invoiceFulfillment = String(invoiceCard.fulfillment ?? "").trim().toLowerCase();
                if (invoiceFulfillment === "pickup" || invoiceFulfillment === "delivery") {
                    let addressObj: Record<string, unknown> = {};
                    try {
                        const raw = order.shipping_address;
                        addressObj =
                            raw && typeof raw === "object"
                                ? { ...(raw as Record<string, unknown>) }
                                : JSON.parse(String(raw ?? "{}"));
                    } catch {
                        addressObj = {};
                    }
                    if (String(addressObj.fulfillment ?? "").trim().toLowerCase() !== invoiceFulfillment) {
                        addressObj.fulfillment = invoiceFulfillment;
                        if (invoiceFulfillment === "pickup" && !String(addressObj.label ?? "").trim()) {
                            addressObj.label = "Pickup at vendor";
                        }
                        const nextAddress = JSON.stringify(addressObj);
                        await pool.query(
                            `UPDATE orders SET shipping_address = $1 WHERE id = $2`,
                            [nextAddress, orderId],
                        );
                        order.shipping_address = nextAddress;
                    }
                }
            } catch {
                // Older invoices have no delivery key; the vendor picks it when shipping.
            }
        }
        if (invoiceRoom && !(Number(order.shipping_fee) > 0) && String(order.fulfillment_status) === "payment_received") {
            const { rows: [paidEvent] } = await pool.query(
                `SELECT meta FROM order_events
                 WHERE order_id = $1 AND stage = 'payment_received'
                 ORDER BY id ASC LIMIT 1`,
                [orderId]
            );
            let meta: Record<string, unknown> = {};
            try {
                meta = typeof paidEvent?.meta === "string" ? JSON.parse(paidEvent.meta) : (paidEvent?.meta ?? {});
            } catch {
                meta = {};
            }
            const agreedFee = Number(meta.estimated_shipping_fee);
            if (Number.isFinite(agreedFee) && agreedFee > 0) {
                await pool.query(`UPDATE orders SET shipping_fee = $1 WHERE id = $2`, [agreedFee, orderId]);
                order.shipping_fee = agreedFee;
            }
        }
    }
    
    customerId = order.customer_id;
    shopId = order.shop_id;
    orderRef = order.order_id


    const { rows:[customer] } = await pool.query(
        `SELECT id, fname, lname, location 
         FROM users 
         WHERE id = $1`,
        [customerId]
    );


    const { rows:[shop] } = await pool.query(
        `SELECT * FROM shops WHERE id = $1`,
        [shopId]
    );

    const { rows:[shopOwner] } = await pool.query(
        `SELECT * FROM users WHERE id = $1`,
        [shop?.ownerid ?? shop?.owner],
    );

    let { rows: order_items } = await pool.query(
        `SELECT * FROM order_items WHERE order_id = $1`,
        [orderId]
    );

    const productIds = order_items.map(
        (item: any) => item.item_id
    );

    const { rows: products } = await pool.query(
        `SELECT * FROM products WHERE id = ANY($1)`,
        [productIds]
    );

    // console.log(products);
  

    const formattedOrderItems = order_items.map((order_item: any) => {
        // products.find(
        //     (p: any) => console.log(p.id, order_item.item_id)
        // )
        return ({
            ...order_item,
            product: products.find(
                (p: any) => parseInt(p.id) === parseInt(order_item.item_id)
            )
        })
    });

    const { rows: order_events } = await pool.query(
        `SELECT * FROM order_events WHERE order_id = $1`,
        [orderId]
    );

    const { rows:[payment_info] } = await pool.query(
        `SELECT * FROM paystack_transactions WHERE reference = $1`,
        [orderRef]
    );
    const { rows:[dispute] } = await pool.query(
        `SELECT * FROM disputes WHERE order_id = $1`,
        [orderId]
    );

    try {
        const { ensureInvoiceOrderAutoAccepted } = await import(
            "../../services/orders/autoAcceptInvoiceOrder.js"
        );
        const healed = await ensureInvoiceOrderAutoAccepted(orderId);
        if (healed) {
            const { rows: [fresh] } = await pool.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
            if (fresh) Object.assign(order, fresh);
            const { rows: freshEvents } = await pool.query(
                `SELECT * FROM order_events WHERE order_id = $1 ORDER BY id ASC`,
                [orderId],
            );
            order_events.splice(0, order_events.length, ...freshEvents);
        }
    } catch (err) {
        console.error("invoice auto-accept heal failed", err);
    }

    let buyerFulfillment = "";
    try {
        const { isPickupShippingAddress } = await import("../../utils/shippingAddress.js");
        if (isPickupShippingAddress(order.shipping_address)) {
            buyerFulfillment = "pickup";
        } else if (String(order.shipping_method ?? "").trim() === "customer_pickup") {
            buyerFulfillment = "pickup";
        } else {
            const paidEvent = order_events.find(
                (row: { stage?: string }) => String(row?.stage ?? "") === "payment_received",
            );
            let meta: Record<string, unknown> = {};
            try {
                const raw = paidEvent?.meta;
                meta = typeof raw === "string" ? JSON.parse(raw) : ((raw as Record<string, unknown>) ?? {});
            } catch {
                meta = {};
            }
            const feeStatus = String(meta.shipping_fee_status ?? "").trim().toLowerCase();
            const estimated = Number(meta.estimated_shipping_fee);
            if (
                feeStatus === "set"
                && (
                    (Number.isFinite(Number(order.shipping_fee)) && Number(order.shipping_fee) === 0)
                    || (Number.isFinite(estimated) && estimated === 0)
                )
            ) {
                buyerFulfillment = "pickup";
            } else {
                buyerFulfillment = "delivery";
            }
        }
        if (buyerFulfillment === "pickup") {
            let addressObj: Record<string, unknown> = {};
            try {
                const raw = order.shipping_address;
                addressObj =
                    raw && typeof raw === "object"
                        ? { ...(raw as Record<string, unknown>) }
                        : JSON.parse(String(raw ?? "{}"));
            } catch {
                addressObj = {};
            }
            if (String(addressObj.fulfillment ?? "").trim().toLowerCase() !== "pickup") {
                addressObj.fulfillment = "pickup";
                if (!String(addressObj.label ?? "").trim()) {
                    addressObj.label = "Pickup at vendor";
                }
                const nextAddress = JSON.stringify(addressObj);
                await pool.query(`UPDATE orders SET shipping_address = $1 WHERE id = $2`, [
                    nextAddress,
                    orderId,
                ]);
                order.shipping_address = nextAddress;
            }
        }
    } catch {
        buyerFulfillment = "";
    }

    const statusLower = String(order.fulfillment_status ?? "").trim().toLowerCase();
    const pickupReadyStatuses = new Set([
      "order_shipping",
      "order_out_for_delivery",
      "order_delivered",
    ]);
    const isPickupOrder =
      buyerFulfillment === "pickup"
      || String(order.shipping_method ?? "").trim() === "customer_pickup";
    const revealPickupPhone = isPickupOrder && pickupReadyStatuses.has(statusLower);

    let customerOut = customer;
    if (revealPickupPhone && customerId) {
      const { rows: [phoneRow] } = await pool.query<{ phone: string | null }>(
        `SELECT phone FROM users WHERE id = $1 LIMIT 1`,
        [customerId],
      );
      customerOut = { ...customer, phone: phoneRow?.phone ?? null };
    }

    const safeOwner = shopOwner
        ? {
            id: shopOwner.id,
            fname: shopOwner.fname,
            lname: shopOwner.lname,
            location: shopOwner.location,
          }
        : shopOwner;

    return {
        customer: customerOut,
        shop: {
            ...shop,
            owner: safeOwner,
            ...(revealPickupPhone
              ? {}
              : { contactphone: undefined, contactPhone: undefined }),
        },
        dispute,
        room,
        order: {
            ...order,
            buyer_fulfillment: buyerFulfillment || undefined,
            is_pickup: isPickupOrder || undefined,
            reveal_pickup_phone: revealPickupPhone || undefined,
        },
        order_items: formattedOrderItems,
        order_events,
        payment_info
    };
};