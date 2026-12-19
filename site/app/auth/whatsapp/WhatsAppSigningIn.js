"use client";

import Link from "next/link";
import Image from "next/image";
import logo_img from "../../../images/Deedyte.png";
import "./whatsapp-signing-in.css";

export default function WhatsAppSigningIn({
  title,
  message,
  error = false,
  actionHref = "",
  actionLabel = "",
}) {
  return (
    <div className="wa-signing" role={error ? "alert" : "status"} aria-live="polite">
      <div className="wa-signing__card">
        <div className="wa-signing__icon">
          <Image src={logo_img} alt="DeeDyte" width={64} height={64} />
        </div>
        {error ? null : (
          <div className="wa-signing__loader" aria-hidden="true">
            <span className="site-process-loader__spinner site-process-loader__spinner--brand" />
          </div>
        )}
        <h1 className="wa-signing__title">{title}</h1>
        <p className="wa-signing__text">{message}</p>
        {error && actionHref ? (
          <Link className="wa-signing__action" href={actionHref}>
            {actionLabel}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
