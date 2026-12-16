"use client";

/**
 * Dispute Detail Panel Component
 *
 * Detail for the dispute selected in the Disputes list. It follows the mobile app's
 * dispute screen section by section: dispute details, your summary, vendor / order facts
 * with the disputed items, evidence and resolution, closed by the status action.
 *
 * @module components/activities/DisputeDetailPanel
 */

import Link from "next/link";
import {
  IoCallOutline,
  IoCheckmarkCircle,
  IoCubeOutline,
  IoDocumentTextOutline,
  IoImagesOutline,
  IoShieldCheckmarkOutline,
  IoStorefrontOutline,
} from "react-icons/io5";
import { formatDisplayDate } from "../../lib/formatDisplayDate";
import { useBuyerDisputeDetail } from "../../lib/buyerActivities";
import { SUPPORT_PHONE, disputeThemeFor } from "../../lib/orderDetailUi";
import { formatNaira } from "../../app/orders/orderDemoData";
import { StatusPill } from "./DetailParts";
import DetailSheet from "./DetailSheet";
import Image from "next/image";

// ============================================================================
// HELPERS
// ============================================================================

/** Label + value row in the "Dispute Details" card */
function AnalysisField({ label, value, highlight }) {
  return (
    <div className="act-dd-field">
      <p className="act-dd-field__label">{label}</p>
      <p className={`act-dd-field__value${highlight ? " is-highlight" : ""}`}>{value}</p>
    </div>
  );
}

/** Small caption + value cell in the order facts grid */
function MetaCell({ label, value }) {
  return (
    <div className="act-dd-meta__cell">
      <p className="act-dd-meta__label">{label}</p>
      <p className="act-dd-meta__value">{value}</p>
    </div>
  );
}

/**
 * Money value, or a dash when the API did not send one
 * @param {number|null} value
 * @returns {string}
 */
function money(value) {
  return value == null || Number.isNaN(value) ? "—" : formatNaira(value);
}

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {string} props.id - Selected dispute id
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
export default function DisputeDetailPanel({ id, onClose }) {
  const { loading, detail } = useBuyerDisputeDetail(id);
  const theme = disputeThemeFor(detail?.statusKey);

  return (
    <DetailSheet
      title={`Dispute #${detail ? detail.ref : id}`}
      pill={detail ? <StatusPill theme={theme} /> : null}
      loading={loading}
      failed={!detail}
      failedMessage="Could not load this dispute."
      onClose={onClose}
    >
      {detail ? (
        <>
          <div className="act-od-card act-dd-card">
            <p className="act-dd-title">
              <IoShieldCheckmarkOutline size={22} aria-hidden="true" />
              Dispute Details
            </p>
            <AnalysisField label="Dispute reason" value={detail.reason} highlight />
            <AnalysisField label="Payment made to Escrow" value={money(detail.amountPaid)} />
            <AnalysisField label="Your preferred resolution" value={detail.preferred} />
          </div>

          <div className="act-od-card act-dd-card">
            <p className="act-dd-note__head">
              <IoStorefrontOutline size={18} aria-hidden="true" />
              Your summary
            </p>
            <p className="act-dd-note__body">{detail.description || "No summary was added."}</p>
          </div>

          <div className="act-od-card act-dd-card">
            <div className="act-dd-meta">
              <MetaCell label="Vendor" value={detail.vendorName} />
              <MetaCell label="Order date" value={detail.orderDate ? formatDisplayDate(detail.orderDate) : "—"} />
              <MetaCell
                label="Delivery date"
                value={detail.deliveryDate ? formatDisplayDate(detail.deliveryDate) : "—"}
              />
              <MetaCell label="Order no." value={detail.orderNo} />
            </div>

            {detail.items.length > 0 ? (
              <div className="act-dd-table" role="table" aria-label="Disputed items">
                <div className="act-dd-table__row act-dd-table__row--head" role="row">
                  <span role="columnheader">Item name</span>
                  <span role="columnheader">Qty</span>
                  <span role="columnheader">Unit</span>
                  <span role="columnheader">Total</span>
                </div>
                {detail.items.map((item) => (
                  <div key={item.id} className="act-dd-table__row" role="row">
                    <span role="cell">{item.name}</span>
                    <span role="cell">{item.qty ?? "—"}</span>
                    <span role="cell">{money(item.unitPrice)}</span>
                    <span role="cell" className="is-strong">
                      {money(item.total)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="act-dd-empty">
                <IoCubeOutline size={18} aria-hidden="true" />
                No order line item linked to this dispute.
              </p>
            )}
          </div>

          <div className="act-od-card act-dd-card">
            <div className="act-dd-title act-dd-title--stack">
              <IoDocumentTextOutline size={22} aria-hidden="true" />
              <div>
                <p className="act-dd-title__text">Evidence</p>
                <p className="act-dd-title__sub">Your photos &amp; video</p>
              </div>
            </div>
            {detail.evidence.length > 0 ? (
              <div className="act-dd-gallery">
                {detail.evidence.map((ev) => (
                  <figure key={ev.id} className="act-dd-gallery__item">
                    <a className="act-dd-gallery__thumb" href={ev.url} target="_blank" rel="noopener noreferrer">
                      {ev.kind === "video" ? (
                        <video src={ev.url} preload="metadata" muted />
                      ) : (
                        <Image src={ev.url} alt={ev.caption || "Dispute evidence"} unoptimized width={400} height={400} />
                      )}
                      <span className="act-dd-gallery__badge">{ev.kind === "video" ? "VIDEO" : "IMAGE"}</span>
                    </a>
                    {ev.caption ? <figcaption>{ev.caption}</figcaption> : null}
                  </figure>
                ))}
              </div>
            ) : (
              <p className="act-dd-empty act-dd-empty--center">
                <IoImagesOutline size={28} aria-hidden="true" />
                No photos were submitted with this dispute.
              </p>
            )}
          </div>

          {detail.resolution ? (
            <div className="act-od-card act-dd-card">
              <p className="act-od-label">Resolution</p>
              <p className="act-dd-note__body">{detail.resolution}</p>
            </div>
          ) : null}

          {/* Status action, as the app's bottom button */}
          {detail.statusKey === "resolved" ? (
            <Link className="act-dd-action" href="/activities/returns" style={{ background: theme.text }}>
              View return
            </Link>
          ) : detail.statusKey === "open" ? (
            <span className="act-dd-action is-static" style={{ background: theme.text }}>
              <IoCheckmarkCircle size={20} aria-hidden="true" />
              Awaiting response
            </span>
          ) : (
            <a className="act-dd-action" href={`tel:${SUPPORT_PHONE}`} style={{ background: theme.text }}>
              <IoCallOutline size={18} aria-hidden="true" />
              Contact support
            </a>
          )}
        </>
      ) : null}
    </DetailSheet>
  );
}
