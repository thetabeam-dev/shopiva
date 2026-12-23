import { Suspense } from "react";
import SuccessClient from "./SuccessClient";
import SiteLoadingBackdrop from "../../../components/SiteLoadingBackdrop";
import "../whatsapp.css";

export default function WhatsAppSuccessPage() {
  return (
    <Suspense
      fallback={<SiteLoadingBackdrop text="Loading..." />}
    >
      <SuccessClient />
    </Suspense>
  );
}
