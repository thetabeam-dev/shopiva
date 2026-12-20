import express from "express";
import { optionalVerifyToken, verifyToken } from "../middleware/auth.js";
import {
  CreateWhatsAppConnectTicketController,
  DisconnectWhatsAppController,
  EmbeddedSignupController,
  ValidateWhatsAppConnectTicketController,
  WhatsAppStatusController,
} from "../controllers/whatsappConnect.js";
import { SendWhatsAppFlowController } from "../controllers/whatsappFlow.js";
import { ConfirmWhatsAppShippingFeeController } from "../controllers/whatsappShippingFee.js";
import {
  GetWhatsAppProductConfigurationController,
  ValidateWhatsAppProductConfigurationController,
} from "../controllers/whatsappProductConfiguration.js";

export const WhatsAppConnectRouter = express.Router();

/** Authenticated vendor mints a single-use ticket (mobile or web dashboard). */
WhatsAppConnectRouter.post(
  "/api/whatsapp/connect-ticket",
  verifyToken,
  CreateWhatsAppConnectTicketController,
);

/** Public ticket validation for the browser connect page (no vendor id from client). */
WhatsAppConnectRouter.post(
  "/api/whatsapp/validate-ticket",
  ValidateWhatsAppConnectTicketController,
);

/** Submit Meta Embedded Signup authorization result. */
WhatsAppConnectRouter.post(
  "/api/whatsapp/embedded-signup",
  EmbeddedSignupController,
);

/** Status: cookie auth for dashboard, or ticket/connectionId for handoff pages. */
WhatsAppConnectRouter.get(
  "/api/whatsapp/status",
  optionalVerifyToken,
  WhatsAppStatusController,
);

WhatsAppConnectRouter.post(
  "/api/whatsapp/disconnect",
  verifyToken,
  DisconnectWhatsAppController,
);

/** Open a published Flow in the recipient's WhatsApp chat. */
WhatsAppConnectRouter.post("/api/whatsapp/flow", SendWhatsAppFlowController);

WhatsAppConnectRouter.get(
  "/api/whatsapp/products/:productId/configuration",
  GetWhatsAppProductConfigurationController,
);

WhatsAppConnectRouter.post(
  "/api/whatsapp/products/configuration/validate",
  ValidateWhatsAppProductConfigurationController,
);

/** Vendor sets the shipping fee for a buyer who chose ship-to-location. */
WhatsAppConnectRouter.post(
  "/api/whatsapp/shipping-fee",
  verifyToken,
  ConfirmWhatsAppShippingFeeController,
);
