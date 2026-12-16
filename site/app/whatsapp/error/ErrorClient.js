"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import logoImg from "../../../images/Deedyte.png";

const CODE_TITLES = {
  CANCELLED: "Authorization cancelled",
  EXPIRED_TICKET: "Connection link expired",
  INVALID_TICKET: "Invalid connection link",
  TICKET_USED: "Connection link already used",
  META_ERROR: "Meta reported an error",
  EXCHANGE_FAILED: "Could not finish WhatsApp setup",
  BACKEND_UNAVAILABLE: "DeeDyte is unreachable",
};

function safeMessage(raw, code) {
  if (raw && raw.trim()) {
    if (/access_token|authResponse|EAA[A-Za-z0-9]+/i.test(raw)) {
      return "Something went wrong while connecting WhatsApp. Please try again from DeeDyte.";
    }
    return raw.trim().slice(0, 280);
  }
  switch (code) {
    case "CANCELLED":
      return "You closed Meta authorization before finishing.";
    case "EXPIRED_TICKET":
      return "This connection link expired. Sign in to DeeDyte and connect WhatsApp Business again.";
    case "INVALID_TICKET":
    case "TICKET_USED":
      return "This connection link is no longer valid. Start a new connection from DeeDyte.";
    case "CANCELLED":
      return "Connection cancelled.";
    default:
      return "Connection failed. Sign in to DeeDyte and try again.";
  }
}

export default function ErrorClient() {
  const searchParams = useSearchParams();
  const code = searchParams.get("code");
  const message = safeMessage(searchParams.get("message"), code);
  const title = (code && CODE_TITLES[code]) || "Could not connect WhatsApp";

  return (
    <div className="wa-connect-shell">
      <div className="wa-connect-brand">
        <Link href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
          <Image src={logoImg} alt="DeeDyte" width={48} height={48} priority />
        </Link>
        <p className="wa-connect-title">DeeDyte</p>
      </div>
      <div className="wa-connect-card">
        <h1>{title}</h1>
        <p>{message}</p>
        <Link className="wa-connect-btn" href="/whatsapp/connect">
          Try again
        </Link>
        <p className="wa-connect-hint">
          Vendors can also open{" "}
          <Link href="/entrepreneur/settings/integrations/whatsapp">
            Settings → WhatsApp
          </Link>{" "}
          while signed in.
        </p>
      </div>
    </div>
  );
}
