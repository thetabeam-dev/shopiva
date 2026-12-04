import { db } from "../config/database.js";
import { createAndEmitNotification } from "./notifications.js";
import { sendFcmForActivities } from "./firebaseConfig.js";
import { hasDeviceTokens } from "./userDeviceTokens.js";
import { sendNotificationEmail } from "./email.js";

export type InvoiceStatus =
  | "requested"
  | "awaiting_payment"
  | "paid"
  | "cancelled"
  | "declined";

export type InvoiceItem = {
  id?: string;
  title: string;
  qty: number;
  unit: number;
  image?: string;
  productId?: number;
  inventoryId?: number;
  variantLabel?: string;
};

export type InvoiceRow = {
  id: number;
  invoice_no: string;
  share_token: string;
  customer_id: number;
  vendor_id: number | null;
  shop_id: number | null;
  status: InvoiceStatus;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  shipping_address: Record<string, unknown>;
  items: InvoiceItem[];
  shipping_fee: string | number;
  delivery_time: string | null;
  delivery_time_key: string | null;
  merchandise_total: string | number;
  tax_total: string | number;
  total: string | number;
  issued_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
  shop_name?: string | null;
  share_url?: string;
};

const TAX_RATE = 0.1;
const PUBLIC_INVOICE_BASE = "https://www.deedyte.com/invoice";

function makeInvoiceNo() {
  return `#${Date.now().toString().slice(-9)}`;
}

function makeShareToken() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

export function invoiceShareUrl(token: string) {
  return `${PUBLIC_INVOICE_BASE}/${encodeURIComponent(String(token).trim())}`;
}

function asItems(raw: unknown): InvoiceItem[] {
  if (!Array.isArray(raw)) return [];
  const out: InvoiceItem[] = [];
  for (const row of raw) {
    const r = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
    const title = String(r.title ?? r.itemTitle ?? "").trim();
    const qty = Math.max(1, Math.floor(Number(r.qty) || 1));
    const unit = Number(r.unit ?? r.itemAmount ?? r.unitPrice) || 0;
    if (!title || unit <= 0) continue;
    const item: InvoiceItem = { title, qty, unit };
    const id = String(r.id ?? "").trim();
    if (id) item.id = id;
    const image = String(r.image ?? r.itemImage ?? "").trim();
    if (image) item.image = image;
    if (Number(r.productId) > 0) item.productId = Number(r.productId);
    if (Number(r.inventoryId) > 0) item.inventoryId = Number(r.inventoryId);
    const variantLabel = String(r.variantLabel ?? "").trim();
    if (variantLabel) item.variantLabel = variantLabel;
    out.push(item);
  }
  return out;
}

function mapRow(row: InvoiceRow): InvoiceRow & { share_url?: string } {
  const token = String(row.share_token ?? "").trim();
  const mapped: InvoiceRow & { share_url?: string } = {
    ...row,
    vendor_id: row.vendor_id == null ? null : Number(row.vendor_id) || null,
    shop_id: row.shop_id == null ? null : Number(row.shop_id) || null,
    shipping_address:
      row.shipping_address && typeof row.shipping_address === "object"
        ? row.shipping_address
        : {},
    items: asItems(row.items),
    shipping_fee: Number(row.shipping_fee) || 0,
    merchandise_total: Number(row.merchandise_total) || 0,
    tax_total: Number(row.tax_total) || 0,
    total: Number(row.total) || 0,
  };
  if (token) mapped.share_url = invoiceShareUrl(token);
  return mapped;
}

export async function createInvoiceRequest(input: {
  customerId: number;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  shippingAddress: Record<string, unknown>;
}): Promise<InvoiceRow> {
  const customerName = String(input.customerName ?? "").trim();
  const customerPhone = String(input.customerPhone ?? "").trim();
  const customerEmail = String(input.customerEmail ?? "").trim();
  if (customerName.length < 2) throw new Error("Customer name is required");
  if (customerPhone.length < 7) throw new Error("Customer phone is required");
  if (!customerEmail.includes("@")) throw new Error("Customer email is required");
  const shippingAddress =
    input.shippingAddress && typeof input.shippingAddress === "object"
      ? input.shippingAddress
      : {};
  if (!String((shippingAddress as { street?: string }).street ?? "").trim()) {
    throw new Error("Shipping street address is required");
  }

  const pool = await db();
  const invoiceNo = makeInvoiceNo();
  const shareToken = makeShareToken();
  const { rows } = await pool.query<InvoiceRow>(
    `INSERT INTO invoices (
      invoice_no, share_token, customer_id, vendor_id, shop_id, status,
      customer_name, customer_phone, customer_email, shipping_address
    ) VALUES ($1,$2,$3,NULL,NULL,'requested',$4,$5,$6,$7::jsonb)
    RETURNING *`,
    [
      invoiceNo,
      shareToken,
      input.customerId,
      customerName,
      customerPhone,
      customerEmail,
      JSON.stringify(shippingAddress),
    ],
  );
  return mapRow(rows[0]!);
}

export async function getInvoiceByShareToken(token: string): Promise<InvoiceRow | null> {
  const shareToken = String(token ?? "").trim();
  if (!shareToken) return null;
  const pool = await db();
  const { rows } = await pool.query<InvoiceRow>(
    `SELECT i.*, s.name AS shop_name
     FROM invoices i
     LEFT JOIN shops s ON s.id = i.shop_id
     WHERE i.share_token = $1
     LIMIT 1`,
    [shareToken],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

/** Bind an open request to the vendor's shop (first open / before issue). */
export async function claimInvoiceByShareToken(input: {
  shareToken: string;
  vendorId: number;
  shopId: number;
}): Promise<InvoiceRow> {
  const shareToken = String(input.shareToken ?? "").trim();
  const vendorId = Number(input.vendorId);
  const shopId = Number(input.shopId);
  if (!shareToken) throw new Error("Invalid invoice link");
  if (!Number.isFinite(vendorId) || vendorId <= 0) throw new Error("Unauthorized");
  if (!Number.isFinite(shopId) || shopId <= 0) throw new Error("shopId is required");

  const pool = await db();
  const { rows: shopRows } = await pool.query<{ id: number; ownerid: number; name: string }>(
    `SELECT id, ownerid, name
     FROM shops
     WHERE id = $1 AND COALESCE(isactive, true) = true
     LIMIT 1`,
    [shopId],
  );
  const shop = shopRows[0];
  if (!shop) throw new Error("Shop not found");
  if (Number(shop.ownerid) !== vendorId) throw new Error("You do not own this shop");

  const existing = await getInvoiceByShareToken(shareToken);
  if (!existing) throw new Error("Invoice request not found");
  if (existing.status !== "requested") {
    throw new Error("This invoice request was already processed");
  }
  if (existing.customer_id === vendorId) {
    throw new Error("You cannot claim your own invoice request");
  }
  if (existing.vendor_id && Number(existing.vendor_id) !== vendorId) {
    throw new Error("Another vendor already claimed this request");
  }

  const { rows } = await pool.query<InvoiceRow>(
    `UPDATE invoices SET
      vendor_id = $1,
      shop_id = $2,
      updated_at = now()
     WHERE share_token = $3
       AND status = 'requested'
       AND (vendor_id IS NULL OR vendor_id = $1)
     RETURNING *`,
    [vendorId, shopId, shareToken],
  );
  if (!rows[0]) throw new Error("Could not claim invoice request");
  return { ...mapRow(rows[0]), shop_name: shop.name };
}

export async function listCustomerInvoices(customerId: number): Promise<InvoiceRow[]> {
  const pool = await db();
  const { rows } = await pool.query<InvoiceRow>(
    `SELECT i.*, s.name AS shop_name
     FROM invoices i
     LEFT JOIN shops s ON s.id = i.shop_id
     WHERE i.customer_id = $1
     ORDER BY i.created_at DESC
     LIMIT 100`,
    [customerId],
  );
  return rows.map(mapRow);
}

export async function listVendorInvoiceRequests(
  vendorId: number,
  status?: string,
): Promise<InvoiceRow[]> {
  const pool = await db();
  const wanted = String(status ?? "requested").trim().toLowerCase();
  const { rows } = await pool.query<InvoiceRow>(
    `SELECT i.*, s.name AS shop_name
     FROM invoices i
     LEFT JOIN shops s ON s.id = i.shop_id
     WHERE i.vendor_id = $1
       AND ($2 = 'all' OR i.status = $2)
     ORDER BY i.created_at DESC
     LIMIT 100`,
    [vendorId, wanted || "requested"],
  );
  return rows.map(mapRow);
}

export async function getInvoiceForCustomer(
  invoiceId: number,
  customerId: number,
): Promise<InvoiceRow | null> {
  const pool = await db();
  const { rows } = await pool.query<InvoiceRow>(
    `SELECT i.*, s.name AS shop_name
     FROM invoices i
     LEFT JOIN shops s ON s.id = i.shop_id
     WHERE i.id = $1 AND i.customer_id = $2
     LIMIT 1`,
    [invoiceId, customerId],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function getInvoiceForVendor(
  invoiceId: number,
  vendorId: number,
): Promise<InvoiceRow | null> {
  const pool = await db();
  const { rows } = await pool.query<InvoiceRow>(
    `SELECT i.*, s.name AS shop_name
     FROM invoices i
     LEFT JOIN shops s ON s.id = i.shop_id
     WHERE i.id = $1 AND i.vendor_id = $2
     LIMIT 1`,
    [invoiceId, vendorId],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function issueInvoiceFromRequest(input: {
  invoiceId?: number;
  shareToken?: string;
  vendorId: number;
  shopId?: number;
  items: unknown;
  shippingFee: number;
  deliveryTime: string;
  deliveryTimeKey?: string;
}): Promise<InvoiceRow> {
  const pool = await db();
  let existing: InvoiceRow | null = null;
  const shareToken = String(input.shareToken ?? "").trim();
  if (shareToken) {
    existing = await getInvoiceByShareToken(shareToken);
  } else if (Number(input.invoiceId) > 0) {
    existing = await getInvoiceForVendor(Number(input.invoiceId), input.vendorId);
    if (!existing) {
      const { rows } = await pool.query<InvoiceRow>(
        `SELECT i.*, s.name AS shop_name
         FROM invoices i
         LEFT JOIN shops s ON s.id = i.shop_id
         WHERE i.id = $1 AND i.status = 'requested'
           AND (i.vendor_id IS NULL OR i.vendor_id = $2)
         LIMIT 1`,
        [Number(input.invoiceId), input.vendorId],
      );
      existing = rows[0] ? mapRow(rows[0]) : null;
    }
  }
  if (!existing) throw new Error("Invoice request not found");
  if (existing.status !== "requested") {
    throw new Error("This invoice request was already processed");
  }
  if (existing.customer_id === input.vendorId) {
    throw new Error("You cannot invoice your own request");
  }
  if (existing.vendor_id && Number(existing.vendor_id) !== input.vendorId) {
    throw new Error("Another vendor already claimed this request");
  }

  let shopId = Number(input.shopId ?? existing.shop_id) || 0;
  if (!shopId) {
    const { rows: shopRows } = await pool.query<{ id: number }>(
      `SELECT id FROM shops
       WHERE ownerid = $1 AND COALESCE(isactive, true) = true
       ORDER BY id ASC
       LIMIT 1`,
      [input.vendorId],
    );
    shopId = Number(shopRows[0]?.id) || 0;
  }
  if (!shopId) throw new Error("Create a shop before issuing an invoice");

  const { rows: shopRows } = await pool.query<{ id: number; ownerid: number }>(
    `SELECT id, ownerid FROM shops WHERE id = $1 LIMIT 1`,
    [shopId],
  );
  if (!shopRows[0] || Number(shopRows[0].ownerid) !== input.vendorId) {
    throw new Error("You do not own this shop");
  }

  const items = asItems(input.items);
  if (!items.length) throw new Error("Add at least one item");
  const shippingFee = Math.max(0, Number(input.shippingFee) || 0);
  const deliveryTime = String(input.deliveryTime ?? "").trim();
  if (!deliveryTime) throw new Error("Delivery time is required");
  const deliveryTimeKey = String(input.deliveryTimeKey ?? "").trim() || null;

  const merchandiseTotal = items.reduce((sum, row) => sum + row.qty * row.unit, 0);
  const taxTotal = Math.round(merchandiseTotal * TAX_RATE);
  const total = merchandiseTotal + taxTotal + shippingFee;

  const { rows } = await pool.query<InvoiceRow>(
    `UPDATE invoices SET
      vendor_id = $1,
      shop_id = $2,
      status = 'awaiting_payment',
      items = $3::jsonb,
      shipping_fee = $4,
      delivery_time = $5,
      delivery_time_key = $6,
      merchandise_total = $7,
      tax_total = $8,
      total = $9,
      issued_at = now(),
      updated_at = now()
     WHERE id = $10
       AND status = 'requested'
       AND (vendor_id IS NULL OR vendor_id = $1)
     RETURNING *`,
    [
      input.vendorId,
      shopId,
      JSON.stringify(items),
      shippingFee,
      deliveryTime,
      deliveryTimeKey,
      merchandiseTotal,
      taxTotal,
      total,
      existing.id,
    ],
  );
  if (!rows[0]) throw new Error("Could not update invoice");
  const invoice = mapRow(rows[0]);

  const title = "Invoice ready";
  const message = `Your invoice ${invoice.invoice_no} is ready. Total ₦${Number(invoice.total).toLocaleString("en-NG")}. Tap to pay.`;

  try {
    await createAndEmitNotification({
      recipientId: invoice.customer_id,
      title,
      message,
      sourceType: "invoice",
      sourceId: invoice.id,
      role: "buyer",
    });

    const { rows: userRows } = await pool.query<{
      devicetoken: string | null;
      email: string | null;
      fname: string | null;
    }>(`SELECT devicetoken, email, fname FROM users WHERE id = $1`, [invoice.customer_id]);

    const token = userRows[0]?.devicetoken;
    if (hasDeviceTokens(token)) {
      await sendFcmForActivities(token, title, message, null, {
        type: "invoice",
        invoice_id: invoice.id,
        role: "buyer",
        screen: "Invoice",
      });
    }

    const email = String(userRows[0]?.email ?? invoice.customer_email ?? "").trim();
    if (email) {
      await sendNotificationEmail(email, {
        fname: String(userRows[0]?.fname ?? invoice.customer_name.split(" ")[0] ?? "there"),
        title,
        message,
        actionText: "Pay invoice",
      });
    }
  } catch (err) {
    console.error("notify customer of issued invoice failed", err);
  }

  return invoice;
}
