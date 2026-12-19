import { Suspense } from "react";
import WhatsAppOrderLoginClient from "./WhatsAppOrderLoginClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Signing in | DeeDyte",
  robots: { index: false, follow: false },
};

export default function WhatsAppOrderLoginPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-muted">Signing you in…</div>}>
      <WhatsAppOrderLoginClient />
    </Suspense>
  );
}
