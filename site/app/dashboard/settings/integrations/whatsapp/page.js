import { redirect } from "next/navigation";

/** Alias for the vendor WhatsApp settings route. */
export default function DashboardWhatsAppRedirect() {
  redirect("/entrepreneur/settings/integrations/whatsapp");
}
