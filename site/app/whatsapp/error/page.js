import { Suspense } from "react";
import ErrorClient from "./ErrorClient";
import "../whatsapp.css";

export default function WhatsAppErrorPage() {
  return (
    <Suspense
      fallback={
        <div className="wa-connect-shell">
          <p className="wa-connect-status">Loading…</p>
        </div>
      }
    >
      <ErrorClient />
    </Suspense>
  );
}
