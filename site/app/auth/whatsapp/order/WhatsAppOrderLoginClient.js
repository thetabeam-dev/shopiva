"use client";

import React, { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import "../../../styles/xxl.css";
import logo_img from "../../../../images/Deedyte.png";

export default function WhatsAppOrderLoginClient() {
  const searchParams = useSearchParams();
  const token = searchParams.get("t") || "";
  const audience = searchParams.get("as") || "";
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    async function exchange() {
      if (!token) {
        setError("This order link is invalid.");
        return;
      }
      window.history.replaceState({}, "", "/auth/whatsapp/order");
      try {
        const response = await fetch("/api/auth/whatsapp/order-exchange", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ token, as: audience }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.ok || typeof data.redirect !== "string") {
          setError(data?.error || "This order link is invalid or has expired.");
          return;
        }
        window.location.replace(data.redirect);
      } catch {
        setError("This order link could not be used. Sign in with your email instead.");
      }
    }

    void exchange();
  }, [token, audience]);

  return (
    <div className="enetrepreneur-signup-form">
      <div className="form-cnt">
        <section style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <Link href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
            <Image src={logo_img} style={{ height: "40px", width: "40px", borderRadius: "7px" }} alt="Deedyte" />
          </Link>
          <h2 style={{ margin: "16px 0 8px", fontSize: "1.25rem", color: "#333" }}>
            {error ? "Could not open this order" : "Signing you in"}
          </h2>
          <p style={{ margin: "0 0 16px", fontSize: "14px", color: "#666" }}>
            {error || "Opening your DeeDyte order from WhatsApp."}
          </p>
          {error ? (
            <Link href="/auth/login" style={{ color: "#00926e", fontWeight: 700 }}>
              Sign in with email
            </Link>
          ) : null}
        </section>
      </div>
    </div>
  );
}
