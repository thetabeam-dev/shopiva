import { Suspense } from "react";
import ResetPasswordPageClient from "./ResetPasswordPageClient";
import SiteLoadingBackdrop from "../../../../components/SiteLoadingBackdrop";

export const dynamic = "force-dynamic";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<SiteLoadingBackdrop text="Loading..." />}>
      <ResetPasswordPageClient />
    </Suspense>
  );
}
