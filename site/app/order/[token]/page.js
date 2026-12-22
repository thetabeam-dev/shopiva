"use client";

/**
 * Signed WhatsApp order landing page.
 * Vendors open the full order in the DeeDyte app. Installed apps take the
 * Universal / App Link; otherwise DownloadAppGate sends the store with this
 * page as the install referrer.
 * Numeric `/order/:id` links use the iOS clipboard install landing.
 */
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import DownloadAppGate from "@/components/DownloadAppGate";
import DeferredInstallLanding from "@/components/DeferredInstallLanding";
import { SITE_ORIGIN } from "@/lib/siteNavigation";
import Image from "next/image";

export default function OrderAppLandingPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const token = typeof params?.token === "string" ? params.token.trim() : "";
  const vendor = String(searchParams?.get("as") ?? "").trim().toLowerCase() === "vendor";
  const [gateOpen, setGateOpen] = useState(true);

  const pageUrl = useMemo(() => {
    if (!token) return `${SITE_ORIGIN}/order`;
    const base = `${SITE_ORIGIN}/order/${encodeURIComponent(token)}`;
    return vendor ? `${base}?as=vendor` : base;
  }, [token, vendor]);

  useEffect(() => {
    if (!token || /^\d+$/.test(token) || typeof window === "undefined") return;
    const custom = `deedyte://order/${encodeURIComponent(token)}${vendor ? "?as=vendor" : ""}`;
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
  }, [token, vendor]);

  if (/^\d+$/.test(token)) {
    return (
      <DeferredInstallLanding
        destination={`/order/${encodeURIComponent(token)}`}
        title="Open this order in DeeDyte"
        message="If DeeDyte is installed, this link opens the order in the app. Otherwise copy the link and install DeeDyte."
      />
    );
  }

  if (!token) {
    return (
      <main style={{ padding: 32, textAlign: "center" }}>
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>Invalid order link</h1>
        <p style={{ marginTop: 12, color: "#555" }}>This order link is missing a token.</p>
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
          Open this order in DeeDyte
        </h1>
        <p style={{ marginTop: 10, fontSize: 15, lineHeight: 1.5, color: "#555" }}>
          {vendor
            ? "Vendors view the full order in the DeeDyte app."
            : "Open this order in the DeeDyte app."}
        </p>
      </div>
      {gateOpen ? (
        <DownloadAppGate
          onClose={() => setGateOpen(false)}
          title="Open in the DeeDyte app"
          message={
            vendor
              ? "Vendors view full orders in the DeeDyte app. Download it from the App Store or Play Store — after install, this link opens the order automatically."
              : "Open this order in the DeeDyte app. Download it from the App Store or Play Store if it is not installed yet."
          }
        />
      ) : null}
    </main>
  );
}
