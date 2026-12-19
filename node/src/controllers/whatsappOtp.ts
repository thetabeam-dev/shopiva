import type { Request, Response } from "express";
import type { AuthRequest } from "../middleware/auth.js";
import { sendWhatsAppAuthOtp } from "../whatsapp/client.js";
import {
  checkWhatsAppPhone,
  databaseOtpStore,
  sendWhatsAppOtp,
  verifyWhatsAppOtp,
  type OtpPurpose,
} from "../services/whatsappOtp.js";

const WINDOW_MS = 15 * 60 * 1000;
const hits = new Map<string, number[]>();

function clientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0]!.trim();
  return req.ip || req.socket.remoteAddress || "unknown";
}

export function otpRateLimited(key: string, max: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

export function resetOtpRateLimit(): void {
  hits.clear();
}

function statusOf(error: unknown): number {
  const status = error && typeof error === "object" && "status" in error ? Number((error as { status?: number }).status) : 400;
  return Number.isFinite(status) ? status : 400;
}

function purposeOf(value: unknown): OtpPurpose {
  return value === "link" ? "link" : "login";
}

export async function CheckWhatsAppPhoneController(req: Request, res: Response): Promise<void> {
  if (otpRateLimited(`check:${clientIp(req)}`, 30)) {
    res.status(429).json({ ok: false, error: "Too many requests. Try again later." });
    return;
  }
  try {
    res.status(200).json(checkWhatsAppPhone(req.body?.phone_number));
  } catch (error) {
    res.status(statusOf(error)).json({
      ok: false,
      error: error instanceof Error ? error.message : "Enter a valid international phone number.",
    });
  }
}

export async function SendWhatsAppOtpController(req: Request, res: Response): Promise<void> {
  const ip = clientIp(req);
  const phone = typeof req.body?.phone_number === "string" ? req.body.phone_number.trim() : "";
  if (otpRateLimited(`send-ip:${ip}`, 10) || (phone && otpRateLimited(`send-phone:${phone}`, 5))) {
    res.status(429).json({ ok: false, error: "Too many verification codes. Try again later." });
    return;
  }
  try {
    const sent = await sendWhatsAppOtp({
      phone: req.body?.phone_number,
      purpose: purposeOf(req.body?.purpose),
      store: databaseOtpStore,
      send: (to, otp) => sendWhatsAppAuthOtp(to, otp),
    });
    res.status(200).json({ ok: true, ...sent });
  } catch (error) {
    const retryAt = error && typeof error === "object" && "retry_at" in error
      ? (error as { retry_at?: string }).retry_at
      : undefined;
    res.status(statusOf(error)).json({
      ok: false,
      error: error instanceof Error ? error.message : "The verification code could not be sent.",
      ...(retryAt ? { retry_at: retryAt } : {}),
      ...(error && typeof error === "object" && "code" in error ? { code: (error as { code?: string }).code } : {}),
    });
  }
}

export async function VerifyWhatsAppOtpController(req: Request, res: Response): Promise<void> {
  if (otpRateLimited(`verify:${clientIp(req)}`, 20)) {
    res.status(429).json({ ok: false, error: "Too many verification attempts. Try again later." });
    return;
  }
  try {
    const fcmToken = typeof req.body?.fcmToken === "string" ? req.body.fcmToken : undefined;
    const result = await verifyWhatsAppOtp({
      verificationId: req.body?.verification_id,
      phone: req.body?.phone_number,
      otp: req.body?.otp,
      store: databaseOtpStore,
      ...(fcmToken ? { fcmToken } : {}),
    });
    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        code: result.code,
        error: result.error,
        ...(result.registration_token ? { registration_token: result.registration_token } : {}),
        ...(result.phone_number ? { phone_number: result.phone_number } : {}),
        ...(result.expires_at ? { expires_at: result.expires_at } : {}),
        ...(result.fname ? { fname: result.fname } : {}),
        ...(result.lname ? { lname: result.lname } : {}),
      });
      return;
    }
    if ("linked" in result) {
      res.status(200).json(result);
      return;
    }
    res.status(200).json({
      ok: true,
      message: "Login successful",
      token: result.token,
      user: result.user,
    });
  } catch (error) {
    res.status(statusOf(error)).json({
      ok: false,
      error: error instanceof Error ? error.message : "The code could not be verified.",
    });
  }
}

export async function LinkWhatsAppOtpController(req: AuthRequest, res: Response): Promise<void> {
  const userId = Number(req.user?.id);
  if (!userId) {
    res.status(401).json({ ok: false, error: "Sign in to link a WhatsApp number." });
    return;
  }
  try {
    const result = await verifyWhatsAppOtp({
      verificationId: req.body?.verification_id,
      phone: req.body?.phone_number,
      otp: req.body?.otp,
      store: databaseOtpStore,
      linkUserId: userId,
    });
    if (!result.ok) {
      res.status(result.status).json({ ok: false, code: result.code, error: result.error });
      return;
    }
    res.status(200).json({ ok: true, linked: true, phone_number: "phone_number" in result ? result.phone_number : req.body?.phone_number });
  } catch (error) {
    res.status(statusOf(error)).json({
      ok: false,
      error: error instanceof Error ? error.message : "The WhatsApp number could not be linked.",
    });
  }
}
