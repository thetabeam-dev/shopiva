"use client";

import React, { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import WhatsAppSigningIn from "./WhatsAppSigningIn";

export default function WhatsAppMagicLinkClient() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    async function exchange() {
      if (!token) {
        setError("This sign-in link is invalid.");
        return;
      }
      window.history.replaceState({}, "", "/auth/whatsapp");
      try {
        const response = await fetch("/api/auth/whatsapp/exchange", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ token }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.ok || typeof data.redirect !== "string") {
          setError(data?.error || "This sign-in link is invalid, expired, or already used.");
          return;
        }
        window.location.replace(data.redirect);
      } catch {
        setError("This sign-in link could not be used. Sign in with your email instead.");
      }
    }

    void exchange();
  }, [token]);

  return (
    <WhatsAppSigningIn
      title={error ? "Could not sign you in" : "Signing you in"}
      message={error || "Opening your DeeDyte page from WhatsApp."}
      error={Boolean(error)}
      actionHref="/auth/login"
      actionLabel="Sign in with email"
    />
  );
}
