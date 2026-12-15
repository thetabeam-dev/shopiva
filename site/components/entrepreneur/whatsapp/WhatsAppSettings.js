"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  disconnectWhatsApp,
  fetchWhatsAppStatus,
} from "../../../lib/integrations/whatsapp";

const CONNECT_HREF = "/whatsapp/connect";

export default function WhatsAppSettings() {
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [disconnecting, setDisconnecting] = useState(false);

  const refreshStatus = useCallback(async () => {
    const result = await fetchWhatsAppStatus();
    if (result.ok) {
      setStatus(result);
      setError("");
      return result;
    }
    setStatus({
      ok: false,
      status: "disconnected",
      businessName: null,
      phoneNumber: null,
      wabaId: null,
    });
    if (result.error?.message) setError(result.error.message);
    return result;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      await refreshStatus();
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshStatus]);

  const onDisconnect = async () => {
    if (disconnecting) return;
    setDisconnecting(true);
    setError("");
    setMessage("");
    try {
      const result = await disconnectWhatsApp();
      if (!result.ok) {
        setError(result.error?.message || "Could not disconnect WhatsApp.");
        return;
      }
      setMessage("WhatsApp Business disconnected.");
      await refreshStatus();
    } finally {
      setDisconnecting(false);
    }
  };

  const connected =
    status?.status === "connected" || status?.status === "pending";

  return (
    <div className="wa-settings-page">
      {/* Use divs — global entrepreneur CSS targets bare `header` as 100vh flex. */}
      <div className="wa-settings-header">
        <h5>WhatsApp Business</h5>
        <p>
          Connect the WhatsApp Business number you already use so buyers can reach
          your DeeDyte shop. You can keep WhatsApp Business on your phone
          (coexistence). Meta handles sign-in; DeeDyte finishes setup on our
          servers. Your Meta password and access tokens never appear in this
          browser.
        </p>
        <div className="wa-settings-actions">
          <Link href={CONNECT_HREF} className="wa-btn-primary">
            Connect WhatsApp Business
          </Link>
        </div>
      </div>

      {error ? <p className="wa-settings-error">{error}</p> : null}
      {message ? <p className="wa-settings-ok">{message}</p> : null}

      {connected ? (
        <div className="wa-settings-card">
          <h6>Connected</h6>
          {loading ? (
            <p className="wa-settings-muted">Refreshing connection status…</p>
          ) : null}
          <div className="wa-settings-grid">
            <p>
              <span>Status</span>
              <strong>{status.status}</strong>
            </p>
            {status.businessName ? (
              <p>
                <span>Business</span>
                <strong>{status.businessName}</strong>
              </p>
            ) : null}
            {status.phoneNumber ? (
              <p>
                <span>WhatsApp number</span>
                <strong>{status.phoneNumber}</strong>
              </p>
            ) : null}
            {status.wabaId ? (
              <p>
                <span>WABA ID</span>
                <strong>{status.wabaId}</strong>
              </p>
            ) : null}
          </div>
          <div className="wa-settings-actions">
            <button
              type="button"
              className="wa-btn-danger"
              onClick={onDisconnect}
              disabled={disconnecting}
            >
              {disconnecting ? "Disconnecting…" : "Disconnect WhatsApp"}
            </button>
          </div>
        </div>
      ) : (
        <div className="wa-settings-card">
          <h6>Not connected</h6>
          <p className="wa-settings-muted">
            Link your existing WhatsApp Business app number without uninstalling
            the app or giving up that number.
          </p>
          {loading ? (
            <p className="wa-settings-muted">Loading connection status…</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
