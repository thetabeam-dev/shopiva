import { sendEmail } from "../services/email.js";

export const SUPPORT_INBOX = "admin@deedyte.com";

const TOPIC_LABELS: Record<string, string> = {
  general_inquiry: "General inquiry",
  order_support: "Order support",
  account: "Account",
  selling: "Selling on DeeDyte",
  payment: "Payment",
  delivery: "Delivery",
  privacy_request: "Privacy request",
  technical_issue: "Technical issue",
};

export type SupportRequest = {
  name: string;
  email: string;
  topic: string;
  message: string;
  whatsapp: string;
};

function clean(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function topicLabel(topic: string): string {
  const key = topic.trim().toLowerCase().replace(/\s+/g, "_");
  return TOPIC_LABELS[key] || clean(topic, 80) || "General inquiry";
}

export function supportEmailContent(request: SupportRequest): { subject: string; text: string; replyTo?: string } | null {
  const name = clean(request.name, 80);
  const email = clean(request.email, 120);
  const message = request.message.trim().slice(0, 2000);
  if (!name || !email || !message) return null;
  const topic = topicLabel(request.topic);
  const whatsapp = clean(request.whatsapp, 32);
  return {
    subject: `WhatsApp support: ${topic}`,
    ...(email.includes("@") ? { replyTo: email } : {}),
    text: [
      `Name: ${name}`,
      `Email: ${email}`,
      whatsapp ? `WhatsApp: ${whatsapp}` : "",
      `Topic: ${topic}`,
      "",
      message,
    ].filter((line, index, lines) => line !== "" || lines[index - 1] !== "").join("\n"),
  };
}

export async function sendSupportEmail(request: SupportRequest): Promise<boolean> {
  const content = supportEmailContent(request);
  if (!content) return false;
  await sendEmail({
    to: SUPPORT_INBOX,
    subject: content.subject,
    text: content.text,
    ...(content.replyTo ? { replyTo: content.replyTo } : {}),
  });
  return true;
}
