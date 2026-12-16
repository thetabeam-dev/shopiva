"use client";

/**
 * Shared invoice request landing page.
 * Installed apps open via Universal / App Links; otherwise DownloadAppGate
 * sends a Play Store install referrer with this page as `deeplink` (same as
 * product / shop deferred linking).
 */
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import DownloadAppGate from "@/components/DownloadAppGate";
import { SITE_ORIGIN } from "@/lib/siteNavigation";
import Image from "next/image";

export default function InvoiceShareLandingPage() {
  const params = useParams();
  const token = typeof params?.token === "string" ? params.token.trim() : "";
  const [gateOpen, setGateOpen] = useState(true);

  const pageUrl = useMemo(() => {
    if (!token) return `${SITE_ORIGIN}/invoice`;
    return `${SITE_ORIGIN}/invoice/${encodeURIComponent(token)}`;
  }, [token]);

  useEffect(() => {
    if (!token || typeof window === "undefined") return;
    // Nudge installed apps that missed the Universal / App Link handoff.
    const custom = `deedyte://invoice/${encodeURIComponent(token)}`;
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    iframe.src = custom;
    document.body.appendChild(iframe);
    const timer = setTimeout(() => {
      try {
        document.body.removeChild(iframe);
      } catch {
        // ignore
      }
    }, 1500);
    return () => {
      clearTimeout(timer);
      try {
        document.body.removeChild(iframe);
      } catch {
        // ignore
      }
    };
  }, [token]);

  if (!token) {
    return (
      <main style={{ padding: 32, textAlign: "center" }}>
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>Invalid invoice link</h1>
        <p style={{ marginTop: 12, color: "#555" }}>This invoice request link is missing a token.</p>
        <a href="/" style={{ color: "#00926E", fontWeight: 700 }}>
          Back to DeeDyte
        </a>
      </main>
    );
  }

  return (
    <main style={{ minHeight: "100vh", background: "#F4F5F7", padding: 24 }}>
      <div style={{ maxWidth: 480, margin: "48px auto 0", textAlign: "center" }}>
        <a href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
          <Image src="/Deedyte.png" alt="DeeDyte" width={64} height={64} style={{ borderRadius: 14 }} unoptimized />
        </a>
        <h1 style={{ marginTop: 20, fontSize: 24, fontWeight: 800, color: "#111" }}>
          Invoice request
        </h1>
        <p style={{ marginTop: 10, fontSize: 15, lineHeight: 1.5, color: "#555" }}>
          Open this link in the DeeDyte app to claim the request, add items, shipping fee, and
          delivery time.
        </p>
        <p style={{ marginTop: 16, fontSize: 13, color: "#00926E", wordBreak: "break-all" }}>
          {pageUrl}
        </p>
      </div>
      {gateOpen ? (
        <DownloadAppGate
          onClose={() => setGateOpen(false)}
          title="Open in the DeeDyte app"
          message="Vendors fulfill invoice requests in the DeeDyte app. Download it from the App Store or Play Store — after install, this link opens the request automatically."
        />
      ) : null}
    </main>
  );
}
