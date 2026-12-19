import { Suspense } from "react";
import WhatsAppMagicLinkClient from "./WhatsAppMagicLinkClient";
import WhatsAppSigningIn from "./WhatsAppSigningIn";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Signing in | DeeDyte",
  robots: { index: false, follow: false },
};

export default function WhatsAppMagicLinkPage() {
  return (
    <Suspense
      fallback={
        <WhatsAppSigningIn
          title="Signing you in"
          message="Opening your DeeDyte page from WhatsApp."
        />
      }
    >
      <WhatsAppMagicLinkClient />
    </Suspense>
  );
}
