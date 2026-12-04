import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth.js";
import {
  createInvoiceRequest,
  getInvoiceForCustomer,
  listCustomerInvoices,
} from "../../services/invoices.js";

export async function PostBuyerInvoiceRequestController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const customer =
      body.customer && typeof body.customer === "object"
        ? (body.customer as Record<string, unknown>)
        : {};
    const shippingAddress =
      body.shippingAddress && typeof body.shippingAddress === "object"
        ? (body.shippingAddress as Record<string, unknown>)
        : {};
    const invoice = await createInvoiceRequest({
      customerId: userId,
      customerName: String(customer.name ?? body.customerName ?? ""),
      customerPhone: String(customer.phone ?? body.customerPhone ?? ""),
      customerEmail: String(customer.email ?? body.customerEmail ?? ""),
      shippingAddress,
    });
    res.status(201).json({ invoice });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function GetBuyerInvoicesController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const invoices = await listCustomerInvoices(userId);
    res.status(200).json({ invoices });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function GetBuyerInvoiceByIdController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const invoiceId = Number(req.params.invoiceId);
    if (!Number.isFinite(invoiceId) || invoiceId <= 0) {
      res.status(400).json({ error: "invoiceId is required" });
      return;
    }
    const invoice = await getInvoiceForCustomer(invoiceId, userId);
    if (!invoice) {
      res.status(404).json({ error: "Invoice not found" });
      return;
    }
    res.status(200).json({ invoice });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}
