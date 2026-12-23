import { Suspense } from "react";
import ErrorClient from "./ErrorClient";
import SiteLoadingBackdrop from "../../../components/SiteLoadingBackdrop";
import "../whatsapp.css";

export default function WhatsAppErrorPage() {
  return (
    <Suspense
      fallback={<SiteLoadingBackdrop text="Loading..." />}
    >
      <ErrorClient />
    </Suspense>
  );
}
