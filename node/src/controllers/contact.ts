/**
 * CONTACT CONTROLLER
 *
 * Public "Contact us" form on the website. Emails the message to the DeeDyte inbox
 * (CONTACT_INBOX, default admin@deedyte.com) with the visitor's address as Reply-To.
 */

import type { Request, Response } from "express";
import { sendEmail } from "../services/email.js";

const INBOX = process.env.CONTACT_INBOX || "admin@deedyte.com";

const TOPICS: Record<string, string> = {
  general: "General inquiry",
  privacy: "Privacy request",
  account: "Account support",
  vendor: "Vendor / shop support",
  legal: "Legal",
  order: "Order or payment issue",
};

const MAX_NAME = 120;
const MAX_EMAIL = 200;
const MAX_MESSAGE = 5000;

/** Simple in-memory limiter: 5 messages per IP per 10 minutes */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Strips line breaks so a header value cannot be injected */
function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export async function PostContactMessageController(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    // Honeypot: real visitors never fill this hidden field
    if (typeof body.website === "string" && body.website.trim()) {
      res.status(200).json({ ok: true });
      return;
    }

    const name = oneLine(typeof body.name === "string" ? body.name : "");
    const email = oneLine(typeof body.email === "string" ? body.email : "");
    const topicKey = typeof body.topic === "string" && TOPICS[body.topic] ? body.topic : "general";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (name.length < 2 || name.length > MAX_NAME) {
      res.status(400).json({ error: "Please enter your name." });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > MAX_EMAIL) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }
    if (message.length < 10) {
      res.status(400).json({ error: "Please write a little more (at least 10 characters)." });
      return;
    }
    if (message.length > MAX_MESSAGE) {
      res.status(400).json({ error: `Your message is too long (max ${MAX_MESSAGE} characters).` });
      return;
    }

    const ip = String(req.ip || req.headers["x-forwarded-for"] || "unknown");
    if (rateLimited(ip)) {
      res.status(429).json({ error: "Too many messages. Please try again in a few minutes." });
      return;
    }

    const topic = TOPICS[topicKey] ?? "General inquiry";
    await sendEmail({
      to: INBOX,
      replyTo: `"${name.replace(/"/g, "")}" <${email}>`,
      subject: `[DeeDyte contact] ${topic} from ${name}`,
      text: `Name: ${name}\nEmail: ${email}\nTopic: ${topic}\n\n${message}`,
      html: `<p><strong>Name:</strong> ${escapeHtml(name)}<br/><strong>Email:</strong> ${escapeHtml(email)}<br/><strong>Topic:</strong> ${escapeHtml(topic)}</p><p style="white-space:pre-wrap">${escapeHtml(message)}</p>`,
    });

    res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Contact form email failed:", error);
    res.status(500).json({ error: "We could not send your message. Please try again or email admin@deedyte.com." });
  }
}
