import express from "express";
import {
  ExchangeWhatsAppMagicLinkController,
  ExchangeWhatsAppOrderViewController,
  GenerateWhatsAppMagicLinkController,
} from "../controllers/whatsappMagicLink.js";
import {
  CheckWhatsAppPhoneController,
  LinkWhatsAppOtpController,
  SendWhatsAppOtpController,
  VerifyWhatsAppOtpController,
} from "../controllers/whatsappOtp.js";
import { verifyToken } from "../middleware/auth.js";

export const WhatsAppMagicLinkRouter = express.Router();

WhatsAppMagicLinkRouter.post("/api/auth/whatsapp/generate", GenerateWhatsAppMagicLinkController);
WhatsAppMagicLinkRouter.post("/api/auth/whatsapp/exchange", ExchangeWhatsAppMagicLinkController);
WhatsAppMagicLinkRouter.post("/api/auth/whatsapp/order-exchange", ExchangeWhatsAppOrderViewController);
WhatsAppMagicLinkRouter.post("/api/auth/whatsapp/check", CheckWhatsAppPhoneController);
WhatsAppMagicLinkRouter.post("/api/auth/whatsapp/send-otp", SendWhatsAppOtpController);
WhatsAppMagicLinkRouter.post("/api/auth/whatsapp/verify-otp", VerifyWhatsAppOtpController);
WhatsAppMagicLinkRouter.post("/api/auth/whatsapp/link", verifyToken, LinkWhatsAppOtpController);
