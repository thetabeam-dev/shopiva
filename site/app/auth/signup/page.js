import { Suspense } from "react";
import SignupPageClient from "./SignupPageClient";
import SiteLoadingBackdrop from "../../../components/SiteLoadingBackdrop";

export const dynamic = "force-dynamic";

export default function SignupPage() {
  return (
    <Suspense fallback={<SiteLoadingBackdrop text="Loading..." />}>
      <SignupPageClient />
    </Suspense>
  );
}
