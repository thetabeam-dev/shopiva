import { db } from "../../config/database.js";

const DISPUTE_ORDER_JOIN_SQL = `
  d.order_id IS NOT NULL
  AND trim(d.order_id::text) ~ '^[0-9]+$'
  AND o.id = trim(d.order_id::text)::bigint
`;

export const disputesTransformer = async (
    shopId: String | Number,
    vendorId: String | Number
) => {
    const pool = await db();
    const sid = String(shopId);
    const vid = String(vendorId);

    const { rows: [shopRow] } = await pool.query(
        `SELECT ownerid FROM shops WHERE id = $1::bigint LIMIT 1`,
        [sid]
    );
    if (!shopRow) throw new Error("Shop not found");
    if (String(shopRow.ownerid) !== vid) throw new Error("Forbidden");

    const { rows: disputes } = await pool.query(
        `SELECT d.*
         FROM disputes d
         LEFT JOIN orders o ON ${DISPUTE_ORDER_JOIN_SQL}
         WHERE o.shop_id = $1
            OR (d.metadata->>'shop_id') = $1
         ORDER BY d.created_at DESC`,
        [sid]
    );

    const disputeList: any[] = [];
    await Promise.all(disputes.map(async (dispute) => {
        const { rows: [order] } = await pool.query(
            `SELECT * FROM orders WHERE id = $1`,
            [dispute.order_id]
        );
        const { rows: [customer] } = await pool.query(
            `SELECT * FROM users WHERE id = $1`,
            [dispute.customer_id]
        );
        const { rows: order_items_raw } = await pool.query(
            `SELECT * FROM order_items WHERE order_id = $1`,
            [dispute.order_id]
        );
        const order_items = await Promise.all(order_items_raw.map(async (item) => {
            const { rows: [product] } = await pool.query(
                `SELECT name FROM products WHERE id = $1`,
                [item.item_id]
            );
            return {
                ...item,
                name: product?.name ?? null,
            };
        }));

        const { rows: [order_event] } = await pool.query(
            `SELECT * FROM order_events WHERE order_id = $1 AND stage = $2`,
            [dispute.order_id, "order_delivered"]
        );

        disputeList.push({
            ...dispute,
            order,
            customer,
            order_event,
            order_items,
        });
    }));
    return disputeList;
};
