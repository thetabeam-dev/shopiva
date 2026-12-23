"use client";

/**
 * Detail Sheet Component
 *
 * The frame every activity detail shares. One element, two presentations
 * (see the activities stylesheets):
 * - laptop (>= 1200px): a column on the right, so the list on the left shrinks
 * - tablet / mobile: a bottom sheet that slides up over the page
 * The title row stays pinned while the content scrolls.
 *
 * @module components/activities/DetailSheet
 */

import { useEffect } from "react";
import { IoClose } from "react-icons/io5";
import SiteLoadingBackdrop from "../SiteLoadingBackdrop";
import "./assets/status-bar.css";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Matches the stylesheet breakpoint where the panel becomes a bottom sheet */
const SHEET_MAX_WIDTH = 1199;

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {string} props.title - e.g. "Order #261"
 * @param {React.ReactNode} [props.pill] - Status pill under the title
 * @param {boolean} props.loading
 * @param {boolean} props.failed - Loaded but nothing came back
 * @param {string} props.failedMessage - Shown when `failed`
 * @param {() => void} props.onClose
 * @param {React.ReactNode} props.children - Detail cards, shown once loaded
 * @param {React.ReactNode} [props.footer] - Pinned to the bottom while the details scroll (the app's action bar)
 * @returns {JSX.Element}
 */
export default function DetailSheet({ title, pill, loading, failed, failedMessage, onClose, children, footer = null }) {
  // Escape closes; the page behind the bottom sheet must not scroll
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);

    const isSheet = window.matchMedia(`(max-width: ${SHEET_MAX_WIDTH}px)`).matches;
    const previousOverflow = document.body.style.overflow;
    if (isSheet) document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <>
      <div className="act-detail-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="act-detail" role="dialog" aria-modal="true" aria-labelledby="act-detail-title">
        {/* Stays pinned to the top while the details scroll */}
        <div className="act-detail__bar">
          <div className="act-detail__grab" aria-hidden="true" />

          <div className="act-detail__head">
            <div>
              <h2 id="act-detail-title" className="act-detail__title">
                {title}
              </h2>
              {pill}
            </div>
            <button type="button" className="act-detail__close" onClick={onClose} aria-label="Close details">
              <IoClose size={20} />
            </button>
          </div>
        </div>

        {loading ? (
          <SiteLoadingBackdrop text="Loading details..." />
        ) : failed ? (
          <p className="act-empty" role="alert">
            {failedMessage}
          </p>
        ) : (
          <>
            <div className="act-detail__body">{children}</div>
            {footer ? <div className="act-detail__footer">{footer}</div> : null}
          </>
        )}
      </div>
    </>
  );
}
