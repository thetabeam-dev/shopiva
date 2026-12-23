import { Suspense } from "react";
import ConfirmEmailPageClient from "./ConfirmEmailPageClient";
import SiteLoadingBackdrop from "../../../../components/SiteLoadingBackdrop";

export const dynamic = "force-dynamic";

export default function ConfirmEmailPage() {
  return (
    <Suspense fallback={<SiteLoadingBackdrop text="Loading..." />}>
      <ConfirmEmailPageClient />
    </Suspense>
  );
}
