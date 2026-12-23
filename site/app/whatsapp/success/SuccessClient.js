"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  clearTicketFromUrl,
  fetchWhatsAppStatus,
  getDeeDyteDeepLink,
  openDeeDyteApp,
  readTicketFromLocation,
} from "../../../lib/integrations/whatsapp";
import logoImg from "../../../images/Deedyte.png";
import SiteLoadingBackdrop from "../../../components/SiteLoadingBackdrop";

export default function SuccessClient() {
  const searchParams = useSearchParams();
  const connectionId = searchParams.get("connectionId") || undefined;
  const previewBusiness = searchParams.get("businessName");
  const previewPhone = searchParams.get("phoneNumber");

  const [loading, setLoading] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [businessName, setBusinessName] = useState(previewBusiness);
  const [phoneNumber, setPhoneNumber] = useState(previewPhone);
  const [status, setStatus] = useState("connected");
  const [errorMessage, setErrorMessage] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const ticket = readTicketFromLocation() || undefined;
    clearTicketFromUrl();

    (async () => {
      if (!ticket && !connectionId) {
        if (!cancelled) {
          setConfirmed(false);
          setErrorMessage(
            "Missing connection reference. Return to DeeDyte and try connecting again.",
          );
          setLoading(false);
        }
        return;
      }

      const result = await fetchWhatsAppStatus({ ticket, connectionId });
      if (cancelled) return;

      if (
        result.ok &&
        (result.status === "connected" || result.status === "pending")
      ) {
        setConfirmed(true);
        setBusinessName(result.businessName || previewBusiness);
        setPhoneNumber(result.phoneNumber || previewPhone);
        setStatus(result.status);
      } else {
        setConfirmed(false);
        setErrorMessage(
          result.error?.message ||
            "We could not confirm that WhatsApp Business was connected.",
        );
      }
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [connectionId, previewBusiness, previewPhone]);

  return (
    <div className="wa-connect-shell">
      <div className="wa-connect-brand">
        <Link href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
          <Image src={logoImg} alt="DeeDyte" width={48} height={48} priority />
        </Link>
        <p className="wa-connect-title">DeeDyte</p>
      </div>
      <div className="wa-connect-card">
        {loading ? (
          <SiteLoadingBackdrop text="Confirming WhatsApp connection..." />
        ) : confirmed ? (
          <>
            <h1>WhatsApp Business successfully connected</h1>
            <p>
              Your WhatsApp Business account is linked to DeeDyte. You can keep
              using the WhatsApp Business app on your phone. Setup may continue
              briefly on our servers.
            </p>
            <dl className="wa-success-dl">
              <div>
                <dt>Status</dt>
                <dd>{status}</dd>
              </div>
              {businessName ? (
                <div>
                  <dt>Business</dt>
                  <dd>{businessName}</dd>
                </div>
              ) : null}
              {phoneNumber ? (
                <div>
                  <dt>WhatsApp number</dt>
                  <dd>{phoneNumber}</dd>
                </div>
              ) : null}
            </dl>
            <button
              type="button"
              className="wa-connect-btn"
              onClick={() => openDeeDyteApp()}
            >
              Return to DeeDyte
            </button>
            <p className="wa-connect-hint">Opens {getDeeDyteDeepLink()}</p>
            <p className="wa-connect-hint">
              Or manage the connection in{" "}
              <Link href="/entrepreneur/settings/integrations/whatsapp">
                vendor settings
              </Link>
              .
            </p>
          </>
        ) : (
          <>
            <h1>Connection not confirmed</h1>
            <p>{errorMessage}</p>
            <Link className="wa-connect-btn" href="/whatsapp/connect">
              Try again
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
