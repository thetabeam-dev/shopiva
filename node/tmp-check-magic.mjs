import { db } from "./dist/config/database.js";
import { createMagicLink } from "./dist/services/whatsappMagicLink.js";
import { orderSmartLink } from "./dist/whatsapp/orderLink.js";

const pool = await db();
const notices = await pool.query(
  `SELECT order_id, recipient_role, sent_at FROM whatsapp_paid_order_notices ORDER BY sent_at DESC LIMIT 8`,
);
console.log("notices", notices.rows);
const orderId = notices.rows[0]?.order_id;
if (orderId) {
  const order = await pool.query(
    `SELECT o.id, o.customer_id, o.payment_status, u.role, u.accountstatus,
            (u.email IS NOT NULL AND btrim(u.email) <> '') AS has_email
     FROM orders o
     LEFT JOIN users u ON u.id::text = o.customer_id
     WHERE o.id = $1`,
    [orderId],
  );
  console.log("order", order.rows[0]);
  const userId = Number(order.rows[0]?.customer_id);
  const dest = orderSmartLink(String(orderId));
  console.log("dest_path", dest.replace(/([?&]t=)[^&]+/, "$1TOKEN"));
  const created = await createMagicLink({ userId, redirectUrl: dest });
  if (created.ok) {
    const url = new URL(created.url);
    console.log("magic", {
      ok: true,
      role: created.role,
      origin: url.origin,
      path: url.pathname,
      hasToken: Boolean(url.searchParams.get("token")),
    });
  } else {
    console.log("magic", created);
  }
}
process.exit(0);
