"use client";

/**
 * Vendor cart shared UI
 *
 * Page shell (buyer header + `vc-page` frame), shop avatar, product media and
 * the confirm dialog shared by the vendor-cart list and the per-vendor cart.
 *
 * @module components/cart/VendorCartParts
 */

import { useEffect } from "react";
import CustomerHeader from "../customers/Header";
import { isVideoUrl } from "../../lib/vendorCart";
import "../../app/styles/xxl.css";
import "./vendorCart.css";
import Image from "next/image";

/** @param {{ children: React.ReactNode }} props */
export function VendorCartShell({ children }) {
  return (
    <>
      <div className="buyer-head">
        <CustomerHeader />
      </div>
      <div className="vc-page">
        <div className="vc-root">{children}</div>
      </div>
    </>
  );
}

/** @param {{ name: string, logo?: string | null, size?: "sm" | "md" }} props */
export function ShopAvatar({ name, logo, size = "md" }) {
  const letter = String(name || "V").trim().charAt(0).toUpperCase() || "V";
  return (
    <div className={`vc-avatar vc-avatar--${size}`} aria-hidden>
      {logo ? <Image src={logo} alt="" unoptimized width={400} height={400} /> : <span>{letter}</span>}
    </div>
  );
}

/** Product image, or a muted looping video for video media. @param {{ uri: string, className?: string }} props */
export function CartMedia({ uri, className = "" }) {
  if (!uri) return <div className={`vc-media vc-media--empty ${className}`} aria-hidden />;
  if (isVideoUrl(uri)) {
    return (
      <video
        className={`vc-media ${className}`}
        src={uri}
        muted
        loop
        playsInline
        autoPlay
        preload="metadata"
        aria-hidden
      />
    );
  }
  return <Image className={`vc-media ${className}`} src={uri} alt="" loading="lazy" unoptimized width={400} height={400} />;
}

/**
 * @param {Object} props
 * @param {string} props.title
 * @param {React.ReactNode} props.children
 * @param {string} props.confirmLabel
 * @param {() => void} props.onConfirm
 * @param {() => void} props.onCancel
 * @param {boolean} [props.busy]
 */
export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel, busy = false }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div className="vc-modal" role="presentation" onClick={() => !busy && onCancel()}>
      <div
        className="vc-modal__sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="vc-confirm-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="vc-confirm-title" className="vc-modal__title">{title}</h2>
        <p className="vc-modal__body">{children}</p>
        <button type="button" className="vc-btn vc-btn--danger" onClick={onConfirm} disabled={busy}>
          {busy ? "Clearing…" : confirmLabel}
        </button>
        <button type="button" className="vc-btn vc-btn--ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  );
}
