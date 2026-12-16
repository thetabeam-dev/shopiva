import express from "express";
import { PostContactMessageController } from "../controllers/contact.js";

export const ContactRouter = express.Router();

/** Public: "Contact us" form on the website. */
ContactRouter.post("/contact", PostContactMessageController);
