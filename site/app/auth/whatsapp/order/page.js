import { Suspense } from "react";
import WhatsAppOrderLoginClient from "./WhatsAppOrderLoginClient";
import WhatsAppSigningIn from "../WhatsAppSigningIn";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Signing in | DeeDyte",
  robots: { index: false, follow: false },
};

export default function WhatsAppOrderLoginPage() {
  return (
    <Suspense
      fallback={
        <WhatsAppSigningIn
          title="Signing you in"
          message="Opening your DeeDyte order from WhatsApp."
        />
      }
    >
      <WhatsAppOrderLoginClient />
    </Suspense>
  );
}
