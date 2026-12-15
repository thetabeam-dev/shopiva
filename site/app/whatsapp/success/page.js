import { Suspense } from "react";
import SuccessClient from "./SuccessClient";
import "../whatsapp.css";

export default function WhatsAppSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="wa-connect-shell">
          <p className="wa-connect-status">Loading…</p>
        </div>
      }
    >
      <SuccessClient />
    </Suspense>
  );
}
