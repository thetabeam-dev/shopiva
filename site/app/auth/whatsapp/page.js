import { Suspense } from "react";
import WhatsAppMagicLinkClient from "./WhatsAppMagicLinkClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Signing in | DeeDyte",
  robots: { index: false, follow: false },
};

export default function WhatsAppMagicLinkPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-muted">Signing you in…</div>}>
      <WhatsAppMagicLinkClient />
    </Suspense>
  );
}
