"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  clearTicketFromUrl,
  createConnectionTicket,
  fetchWhatsAppStatus,
  readTicketFromLocation,
  submitEmbeddedSignup,
  validateConnectionTicket,
} from "../../../lib/integrations/whatsapp";
import MetaEmbeddedSignup from "./MetaEmbeddedSignup";
import logoImg from "../../../images/Deedyte.png";

const LOGIN_HREF = "/auth/login?next=/whatsapp/connect";
const SETTINGS_HREF = "/entrepreneur/settings/integrations/whatsapp";

function mapTicketError(code) {
  switch (code) {
    case "EXPIRED_TICKET":
      return "This connection link has expired. Sign in and connect WhatsApp Business again.";
    case "TICKET_USED":
      return "This connection link was already used. Start a new connection from DeeDyte.";
    case "INVALID_TICKET":
      return "This connection link is invalid. Sign in to DeeDyte to connect WhatsApp Business.";
    case "BACKEND_UNAVAILABLE":
      return "DeeDyte is temporarily unreachable. Check your connection and try again.";
    case "UNAUTHORIZED":
      return "Sign in to DeeDyte to connect WhatsApp Business.";
    default:
      return "Connection failed. Sign in to DeeDyte and try again.";
  }
}

function statusCopy(phase) {
  switch (phase) {
    case "loading":
      return "Preparing your WhatsApp connection.";
    case "needs_auth":
      return "Sign in to DeeDyte to connect WhatsApp Business.";
    case "ready":
      return "Ready to connect. You can keep using WhatsApp Business on your phone.";
    case "opening":
      return "Opening Meta authorization.";
    case "waiting":
      return "Complete the connection in WhatsApp Business.";
    case "processing":
      return "Connecting your WhatsApp account.";
    case "connecting":
      return "Connecting your WhatsApp account.";
    case "success":
      return "WhatsApp Business successfully connected.";
    case "cancelled":
      return "Connection cancelled.";
    case "expired":
      return "This connection link has expired.";
    case "failed":
      return "Connection failed.";
    default:
      return null;
  }
}

/**
 * Website + mobile handoff page for WhatsApp Embedded Signup (Coexistence).
 * Authenticated vendors mint a ticket here; optional `#ticket=` still works for mobile.
 */
export default function WhatsAppConnectFlow() {
  const router = useRouter();
  const [phase, setPhase] = useState("loading");
  const [detail, setDetail] = useState(statusCopy("loading"));
  const [ticket, setTicket] = useState(null);
  const [vendorName, setVendorName] = useState(null);
  const [sdkReady, setSdkReady] = useState(false);
  const launchRef = useRef(null);
  const submittingRef = useRef(false);
  const ticketRef = useRef(null);

  useEffect(() => {
    ticketRef.current = ticket;
  }, [ticket]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setPhase("loading");
      setDetail(statusCopy("loading"));

      const found = readTicketFromLocation();
      clearTicketFromUrl();

      // Optional handoff from mobile (or a previously minted URL).
      if (found) {
        const result = await validateConnectionTicket(found);
        if (cancelled) return;
        if (!result.ok) {
          const code = result.error?.code;
          setPhase(code === "EXPIRED_TICKET" ? "expired" : "failed");
          setDetail(result.error?.message || mapTicketError(code));
          return;
        }
        setTicket(found);
        setVendorName(result.vendorDisplayName || null);
        setPhase("ready");
        setDetail(
          result.vendorDisplayName
            ? `Signed in as ${result.vendorDisplayName}`
            : statusCopy("ready"),
        );
        return;
      }

      // Website path: require an authenticated vendor session, then mint a ticket.
      const existing = await fetchWhatsAppStatus();
      if (cancelled) return;

      if (
        existing.ok &&
        (existing.status === "connected" || existing.status === "pending")
      ) {
        router.replace(SETTINGS_HREF);
        return;
      }

      const ticketResult = await createConnectionTicket();
      if (cancelled) return;

      if (!ticketResult.ok || !ticketResult.ticket) {
        const code = ticketResult.error?.code;
        const unauthorized =
          code === "UNAUTHORIZED" ||
          code === "INVALID_TICKET" ||
          /unauthor/i.test(ticketResult.error?.message || "");
        if (unauthorized) {
          setPhase("needs_auth");
          setDetail(statusCopy("needs_auth"));
          return;
        }
        setPhase("failed");
        setDetail(
          ticketResult.error?.message ||
            "Could not prepare your WhatsApp connection. Please try again.",
        );
        return;
      }

      setTicket(ticketResult.ticket);
      setVendorName(ticketResult.vendorDisplayName || null);
      setPhase("ready");
      setDetail(
        ticketResult.vendorDisplayName
          ? `Signed in as ${ticketResult.vendorDisplayName}`
          : statusCopy("ready"),
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  const registerLaunch = useCallback((launch) => {
    launchRef.current = launch;
  }, []);

  const goError = useCallback(
    (message, code) => {
      const params = new URLSearchParams();
      params.set("message", message);
      if (code) params.set("code", code);
      router.replace(`/whatsapp/error?${params.toString()}`);
    },
    [router],
  );

  const handleSubmit = useCallback(
    async (payload) => {
      const activeTicket = ticketRef.current;
      if (!activeTicket || submittingRef.current) return;
      submittingRef.current = true;
      setPhase("connecting");
      setDetail(statusCopy("connecting"));

      try {
        const result = await submitEmbeddedSignup({
          ticket: activeTicket,
          code: payload.code,
          wabaId: payload.wabaId,
          phoneNumberId: payload.phoneNumberId,
          businessId: payload.businessId,
          event: payload.event,
        });

        if (!result.ok) {
          goError(
            result.error?.message ||
              "WhatsApp authorization could not be completed.",
            result.error?.code,
          );
          return;
        }

        const status = await fetchWhatsAppStatus({
          ticket: activeTicket,
          connectionId: result.connectionId,
        });

        const params = new URLSearchParams();
        if (result.connectionId) params.set("connectionId", result.connectionId);
        if (result.businessName) params.set("businessName", result.businessName);
        if (result.phoneNumber) params.set("phoneNumber", result.phoneNumber);
        const query = params.toString();
        const path = `/whatsapp/success${query ? `?${query}` : ""}#ticket=${encodeURIComponent(activeTicket)}`;

        if (
          (status.ok &&
            (status.status === "connected" || status.status === "pending")) ||
          result.status === "connected" ||
          result.ok
        ) {
          window.location.replace(path);
          return;
        }

        goError(
          status.error?.message ||
            "Connection could not be confirmed. Please try again.",
          status.error?.code,
        );
      } finally {
        submittingRef.current = false;
      }
    },
    [goError],
  );

  const onConnectClick = () => {
    if (!sdkReady || phase !== "ready" || !ticket) return;
    setPhase("opening");
    setDetail(statusCopy("opening"));
    launchRef.current?.();
    window.setTimeout(() => {
      setPhase((current) => {
        if (current !== "opening") return current;
        setDetail(statusCopy("waiting"));
        return "waiting";
      });
    }, 400);
  };

  const canConnect =
    phase === "ready" && sdkReady && Boolean(ticket) && !submittingRef.current;

  return (
    <div className="wa-connect-shell">
      <div className="wa-connect-brand">
        <Link href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
          <Image
            src={logoImg}
            alt="DeeDyte"
            width={48}
            height={48}
            className="wa-connect-logo"
            priority
          />
        </Link>
        <div>
          <p className="wa-connect-title">DeeDyte</p>
          <p className="wa-connect-sub">WhatsApp Business</p>
        </div>
      </div>

      <div className="wa-connect-card">
        <h1>Connect WhatsApp Business</h1>
        <p>
          Link the WhatsApp Business number you already use. You can keep the
          WhatsApp Business app on your phone (coexistence) — DeeDyte never sees
          your Meta password.
        </p>
        {vendorName ? <p className="wa-connect-vendor">{vendorName}</p> : null}
        {detail ? (
          <p
            className={
              phase === "failed" || phase === "expired" || phase === "cancelled"
                ? "wa-connect-error"
                : "wa-connect-status"
            }
            role="status"
          >
            {detail}
          </p>
        ) : null}

        {phase === "needs_auth" ? (
          <div className="wa-connect-actions">
            <Link className="wa-connect-btn" href={LOGIN_HREF}>
              Sign in to DeeDyte
            </Link>
            <Link className="wa-connect-secondary" href={SETTINGS_HREF}>
              Open vendor WhatsApp settings
            </Link>
          </div>
        ) : (
          <button
            type="button"
            className="wa-connect-btn"
            onClick={onConnectClick}
            disabled={!canConnect}
          >
            Connect WhatsApp Business
          </button>
        )}

        {phase === "failed" || phase === "expired" ? (
          <p className="wa-connect-hint">
            <Link href="/whatsapp/connect">Try again</Link>
            {" · "}
            <Link href={SETTINGS_HREF}>Settings → WhatsApp</Link>
          </p>
        ) : null}
      </div>

      {ticket && phase !== "needs_auth" ? (
        <MetaEmbeddedSignup
          enabled={phase !== "expired" && phase !== "failed"}
          registerLaunch={registerLaunch}
          onSdkReady={() => setSdkReady(true)}
          onSdkError={(message) => {
            setSdkReady(false);
            setPhase("failed");
            setDetail(message || statusCopy("failed"));
          }}
          onFlowEvent={(event) => {
            if (event.kind === "cancel") {
              setPhase("cancelled");
              goError("Connection cancelled.", "CANCELLED");
              return;
            }
            if (event.kind === "error") {
              goError(event.message || statusCopy("failed"), "META_ERROR");
              return;
            }
            if (event.kind === "finish") {
              const coexistence =
                String(event.event || "").includes(
                  "WHATSAPP_BUSINESS_APP_ONBOARDING",
                );
              setPhase("processing");
              setDetail(
                coexistence
                  ? "Complete the connection in WhatsApp Business."
                  : statusCopy("processing"),
              );
            }
          }}
          onReadyToSubmit={(payload) => {
            setPhase("connecting");
            setDetail(statusCopy("connecting"));
            void handleSubmit(payload);
          }}
          onLoginDismissed={() => {
            if (submittingRef.current) return;
            setPhase("cancelled");
            goError("Connection cancelled.", "CANCELLED");
          }}
        />
      ) : null}
    </div>
  );
}
