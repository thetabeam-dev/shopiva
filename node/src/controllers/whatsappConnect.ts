import type { Response } from "express";
import type { AuthRequest } from "../middleware/auth.js";
import {
  WhatsAppConnectError,
  completeEmbeddedSignup,
  createConnectTicket,
  disconnectVendorWhatsApp,
  getConnectionStatus,
  validateConnectTicket,
} from "../services/whatsappEmbeddedSignup.js";

function siteOrigin(): string {
  return (
    process.env.WHATSAPP_CONNECT_SITE_ORIGIN?.trim() ||
    process.env.SITE_ORIGIN?.trim() ||
    "https://www.deedyte.com"
  ).replace(/\/+$/, "");
}

function sendError(res: Response, error: unknown) {
  if (error instanceof WhatsAppConnectError) {
    return res.status(error.status).json({
      ok: false,
      error: { code: error.code, message: error.message },
    });
  }
  console.error("WhatsApp connect error:", error);
  return res.status(500).json({
    ok: false,
    error: {
      code: "UNKNOWN",
      message: "Unable to complete WhatsApp connection.",
    },
  });
}

function requireVendorId(req: AuthRequest): number {
  const id = Number(req.user?.id);
  if (!Number.isFinite(id) || id <= 0) {
    throw new WhatsAppConnectError("UNAUTHORIZED", "Unauthorized", 401);
  }
  return id;
}

export async function CreateWhatsAppConnectTicketController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const vendorId = requireVendorId(req);
    const { ticket, expiresAt } = await createConnectTicket(vendorId);
    const vendorDisplayName =
      typeof req.user?.email === "string" && req.user.email.trim()
        ? req.user.email.trim()
        : null;
    res.status(200).json({
      ok: true,
      ticket,
      expiresAt,
      vendorDisplayName,
      connectUrl: `${siteOrigin()}/whatsapp/connect#ticket=${encodeURIComponent(ticket)}`,
    });
  } catch (error) {
    sendError(res, error);
  }
}

export async function ValidateWhatsAppConnectTicketController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const ticket = String(req.body?.ticket ?? "");
    const validated = await validateConnectTicket(ticket);
    res.status(200).json({
      ok: true,
      ticketId: String(validated.ticketId),
      expiresAt: validated.expiresAt,
      vendorDisplayName: validated.vendorDisplayName,
    });
  } catch (error) {
    sendError(res, error);
  }
}

export async function EmbeddedSignupController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const payload: {
      ticket: string;
      code: string;
      wabaId?: string;
      phoneNumberId?: string;
      businessId?: string;
      event?: string;
    } = {
      ticket: String(req.body?.ticket ?? ""),
      code: String(req.body?.code ?? ""),
    };
    if (req.body?.wabaId) payload.wabaId = String(req.body.wabaId);
    if (req.body?.phoneNumberId) payload.phoneNumberId = String(req.body.phoneNumberId);
    if (req.body?.businessId) payload.businessId = String(req.body.businessId);
    if (req.body?.event) payload.event = String(req.body.event);

    const result = await completeEmbeddedSignup(payload);
    res.status(200).json({ ok: true, ...result });
  } catch (error) {
    sendError(res, error);
  }
}

export async function WhatsAppStatusController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const ticket =
      typeof req.query.ticket === "string" ? req.query.ticket : undefined;
    const connectionId =
      typeof req.query.connectionId === "string"
        ? req.query.connectionId
        : undefined;

    const vendorIdRaw = req.user?.id != null ? Number(req.user.id) : NaN;
    const vendorId =
      Number.isFinite(vendorIdRaw) && vendorIdRaw > 0 ? vendorIdRaw : undefined;

    // Authenticated vendor: always scope to that vendor (isolation).
    if (vendorId != null) {
      const owned = await getConnectionStatus({ vendorId });
      res.status(200).json(owned);
      return;
    }

    const lookup: {
      ticket?: string;
      connectionId?: string;
    } = {};
    if (ticket) lookup.ticket = ticket;
    if (connectionId) lookup.connectionId = connectionId;

    const status = await getConnectionStatus(lookup);
    res.status(200).json(status);
  } catch (error) {
    sendError(res, error);
  }
}

export async function DisconnectWhatsAppController(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const vendorId = requireVendorId(req);
    await disconnectVendorWhatsApp(vendorId);
    res.status(200).json({ ok: true, status: "disconnected" });
  } catch (error) {
    sendError(res, error);
  }
}
