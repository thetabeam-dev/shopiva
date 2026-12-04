import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth.js";
import {
  claimInvoiceByShareToken,
  getInvoiceByShareToken,
  getInvoiceForVendor,
  issueInvoiceFromRequest,
  listVendorInvoiceRequests,
} from "../../services/invoices.js";

export async function GetVendorInvoiceRequestsController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const status = String(req.query.status ?? "requested");
    const invoices = await listVendorInvoiceRequests(userId, status);
    res.status(200).json({ invoices });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function GetVendorInvoiceByIdController(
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
    const invoice = await getInvoiceForVendor(invoiceId, userId);
    if (!invoice) {
      res.status(404).json({ error: "Invoice not found" });
      return;
    }
    res.status(200).json({ invoice });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function GetVendorInvoiceByTokenController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const token = String(req.params.token ?? "").trim();
    if (!token) {
      res.status(400).json({ error: "token is required" });
      return;
    }
    const invoice = await getInvoiceByShareToken(token);
    if (!invoice) {
      res.status(404).json({ error: "Invoice request not found" });
      return;
    }
    if (invoice.customer_id === userId) {
      res.status(400).json({ error: "This is your own invoice request" });
      return;
    }
    if (invoice.vendor_id && Number(invoice.vendor_id) !== userId) {
      res.status(403).json({ error: "Another vendor already claimed this request" });
      return;
    }
    res.status(200).json({ invoice });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function PostVendorClaimInvoiceController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const token = String(req.params.token ?? "").trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const shopId = Number(body.shopId ?? body.shop_id);
    const invoice = await claimInvoiceByShareToken({
      shareToken: token,
      vendorId: userId,
      shopId,
    });
    res.status(200).json({ invoice });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function PatchVendorIssueInvoiceController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const invoiceIdParam = String(req.params.invoiceId ?? "").trim();
    const tokenParam = String(req.params.token ?? "").trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const shareToken = String(body.shareToken ?? body.share_token ?? tokenParam ?? "").trim();
    const invoiceId = Number(invoiceIdParam);
    const issueInput: Parameters<typeof issueInvoiceFromRequest>[0] = {
      vendorId: userId,
      items: body.items,
      shippingFee: Number(body.shippingFee ?? body.shipping ?? 0),
      deliveryTime: String(body.deliveryTime ?? ""),
    };
    if (Number.isFinite(invoiceId) && invoiceId > 0) issueInput.invoiceId = invoiceId;
    if (shareToken) issueInput.shareToken = shareToken;
    const shopId = Number(body.shopId ?? body.shop_id);
    if (Number.isFinite(shopId) && shopId > 0) issueInput.shopId = shopId;
    const deliveryTimeKey = String(body.deliveryTimeKey ?? "").trim();
    if (deliveryTimeKey) issueInput.deliveryTimeKey = deliveryTimeKey;
    const invoice = await issueInvoiceFromRequest(issueInput);
    res.status(200).json({ invoice });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}
