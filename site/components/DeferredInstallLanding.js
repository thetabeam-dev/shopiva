"use client";

import { useEffect, useState } from "react";
import { APP_STORE_URL, PLAY_STORE_URL, SITE_ORIGIN } from "@/lib/siteNavigation";

function platform() {
  if (typeof navigator === "undefined") return "other";
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) return "ios";
  if (/Android/i.test(navigator.userAgent)) return "android";
  return "other";
}

function playStoreUrlFor(destination) {
  const pageUrl = `${SITE_ORIGIN}${destination}`;
  const referrer = `deeplink=${encodeURIComponent(pageUrl)}`;
  return `${PLAY_STORE_URL}&referrer=${encodeURIComponent(referrer)}`;
}

export default function DeferredInstallLanding({ destination, title, message }) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [fallbackToken, setFallbackToken] = useState("");
  const [device, setDevice] = useState("ios");

  useEffect(() => {
    setDevice(platform());
  }, []);

  async function copyAndInstall() {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const current = platform();
      if (current === "android") {
        window.location.href = playStoreUrlFor(destination);
        return;
      }
      const response = await fetch("/api/backend/api/deferred-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destination,
          source: "web",
          platform: current === "ios" ? "ios" : "other",
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.success || typeof data.token !== "string") {
        setStatus(data?.error || "Could not prepare the install link.");
        return;
      }
      const clipboardValue = `DEEDYTE_LINK:${data.token}`;
      try {
        await navigator.clipboard.writeText(clipboardValue);
      } catch {
        setFallbackToken(clipboardValue);
        setStatus("Clipboard access failed. Copy the code below, then install DeeDyte.");
        return;
      }
      window.location.href = APP_STORE_URL;
    } catch {
      setStatus("Could not prepare the install link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ minHeight: "100vh", background: "#F4F5F7", padding: 24 }}>
      <div style={{ maxWidth: 480, margin: "48px auto 0", textAlign: "center" }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: "#111" }}>{title}</h1>
        <p style={{ marginTop: 10, fontSize: 15, lineHeight: 1.5, color: "#555" }}>{message}</p>
        <p style={{ marginTop: 8, fontSize: 13, color: "#777" }}>{destination}</p>
        <button
          type="button"
          onClick={() => void copyAndInstall()}
          disabled={busy}
          style={{
            marginTop: 24,
            border: 0,
            borderRadius: 12,
            background: "#00926E",
            color: "#fff",
            fontWeight: 700,
            padding: "14px 18px",
            width: "100%",
          }}
        >
          {busy ? "Preparing…" : "Copy link & install DeeDyte"}
        </button>
        {status ? <p style={{ marginTop: 14, color: "#555" }}>{status}</p> : null}
        {fallbackToken ? (
          <p style={{ marginTop: 10, wordBreak: "break-all", fontWeight: 700 }}>{fallbackToken}</p>
        ) : null}
        {fallbackToken ? (
          <a href={APP_STORE_URL} style={{ display: "inline-block", marginTop: 12, color: "#00926E", fontWeight: 700 }}>
            Open the App Store
          </a>
        ) : null}
      </div>
    </main>
  );
}
