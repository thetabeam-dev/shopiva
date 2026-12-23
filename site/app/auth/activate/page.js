import { Suspense } from "react";
import ActivateAccountClient from "./ActivateAccountClient";
import SiteLoadingBackdrop from "../../../components/SiteLoadingBackdrop";

export const dynamic = "force-dynamic";

export default function ActivateAccountPage() {
  return (
    <Suspense fallback={<SiteLoadingBackdrop text="Loading..." />}>
      <ActivateAccountClient />
    </Suspense>
  );
}
