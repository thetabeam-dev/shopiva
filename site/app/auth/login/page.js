import { Suspense } from "react";
import LoginPageClient from "./LoginPageClient";
import SiteLoadingBackdrop from "../../../components/SiteLoadingBackdrop";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <Suspense fallback={<SiteLoadingBackdrop text="Loading..." />}>
      <LoginPageClient />
    </Suspense>
  );
}
