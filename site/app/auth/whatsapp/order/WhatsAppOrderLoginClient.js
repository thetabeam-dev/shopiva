"use client";

import React, { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import WhatsAppSigningIn from "../WhatsAppSigningIn";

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
    <WhatsAppSigningIn
      title={error ? "Could not open this order" : "Signing you in"}
      message={error || "Opening your DeeDyte order from WhatsApp."}
      error={Boolean(error)}
      actionHref="/auth/login"
      actionLabel="Sign in with email"
    />
  );
}
