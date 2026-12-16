"use client";

/**
 * Open Dispute Modal Component
 *
 * Form for raising a dispute on an order (reason, what was expected / received, item
 * condition, preferred resolution, customer note and photo evidence). Posts to
 * `/buyer/disputes`, as the app's "Open dispute" screen does.
 *
 * @module components/activities/OpenDisputeModal
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { API_BACKEND, buyerAuthHeaders } from "@/reusables/shopBackendAuth";
import "./assets/dispute-modal.css";
import Image from "next/image";

// ============================================================================
// CONSTANTS + HELPERS
// ============================================================================

const DISPUTE_REASON_OPTIONS = [
  { value: "", label: "Choose a reason…" },

  // Delivery issues
  { value: "item_not_received", label: "Item not received — order never arrived" },
  { value: "significant_delay", label: "Significant delay — item is far past expected delivery date" },

  // Item condition / accuracy
  { value: "wrong_item", label: "Wrong item — received something different from my order" },
  { value: "item_damaged", label: "Item damaged — arrived broken or unusable" },
  { value: "not_as_described", label: "Not as described — wrong specs, color, size, or model" },
  { value: "incomplete_order", label: "Incomplete order — missing items, parts, or accessories" },
  { value: "counterfeit_item", label: "Counterfeit or fake — suspected inauthentic product" },

  // Payment & billing
  { value: "unauthorized_charge", label: "Unauthorized charge — I did not make this purchase" },
  { value: "duplicate_charge", label: "Duplicate charge — charged more than once for the same order" },
  { value: "overcharged", label: "Overcharged — billed a different amount than agreed" },
  { value: "refund_not_processed", label: "Refund not processed — approved refund never received" },

  // Seller conduct
  { value: "seller_unresponsive", label: "Seller unresponsive — no reply after multiple attempts" },
  { value: "order_cancelled_no_refund", label: "Order cancelled without refund — seller cancelled but kept payment" },

  { value: "other", label: "Other — describe below" },
];

const ITEM_CONDITION_OPTIONS = [
  { value: "", label: "Select item condition…" },

  // No item involved
  { value: "not_applicable", label: "Not applicable — no item received yet (e.g. non-delivery, delay)" },

  // Item received, condition-based
  { value: "as_described", label: "Item matches listing — issue is unrelated to condition" },
  { value: "minor_damage", label: "Minor damage — slight wear, dents, or torn packaging" },
  { value: "major_damage", label: "Major damage — broken, non-functional, or unusable" },
  { value: "wrong_item", label: "Wrong item received — completely different from what I ordered" },
  { value: "incomplete_item", label: "Incomplete — missing parts, accessories, or components" },
  { value: "not_as_described", label: "Not as described — wrong specs, color, size, or model" },
  { value: "counterfeit", label: "Counterfeit or fake — suspected inauthentic product" },
];

const PREFERRED_RESOLUTION_OPTIONS = [
  { value: "", label: "Choose preferred resolution…" },
  { value: "full_refund", label: "Full refund" },
  { value: "partial_refund", label: "Partial refund" },
  { value: "exchange", label: "Exchange for the correct item" },
];

const EVIDENCE_REQUIRED_CONDITIONS = new Set([
  "minor_damage",
  "major_damage",
  "wrong_item",
  "not_as_described",
]);

/** Max image attachments per dispute; each file must be under MAX_EVIDENCE_FILE_BYTES. */
const MAX_EVIDENCE_FILES = 3;
const MAX_EVIDENCE_FILE_BYTES = 5 * 1024 * 1024;

function isItemNotReceivedReason(preset) {
  return String(preset || "").trim() === "item_not_received";
}

function needsEvidenceFiles(preset, itemCondition) {
  if (isItemNotReceivedReason(preset)) return false;
  if (preset === "wrong_item" || preset === "item_damaged") return true;
  return EVIDENCE_REQUIRED_CONDITIONS.has(itemCondition);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(new Error("Could not read file"));
    r.readAsDataURL(file);
  });
}

function labelForCondition(value) {
  const o = ITEM_CONDITION_OPTIONS.find((x) => x.value === value);
  return o ? o.label : value;
}

function labelForResolution(value) {
  const o = PREFERRED_RESOLUTION_OPTIONS.find((x) => x.value === value);
  return o ? o.label : value;
}

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {number|null} props.orderId - Numeric order id sent to the API
 * @param {string} props.orderNumber - Order number shown in the hint
 * @param {() => void} props.onClose
 * @param {(message: string) => void} props.onSubmitted - Called with a confirmation message after a successful submit
 * @returns {JSX.Element | null}
 */
export default function OpenDisputeModal({ orderId, orderNumber, onClose, onSubmitted }) {
  const [disputeReasonPreset, setDisputeReasonPreset] = useState("");
  const [disputeReasonOther, setDisputeReasonOther] = useState("");
  const [disputeDescription, setDisputeDescription] = useState("");
  const [disputeExpected, setDisputeExpected] = useState("");
  const [disputeReceived, setDisputeReceived] = useState("");
  const [disputeItemCondition, setDisputeItemCondition] = useState("");
  const [disputePreferredResolution, setDisputePreferredResolution] = useState("");
  const [disputeEvidenceAttachments, setDisputeEvidenceAttachments] = useState([]);
  const disputeEvidenceRef = useRef([]);
  const [disputeSubmitting, setDisputeSubmitting] = useState(false);
  const [disputeFormError, setDisputeFormError] = useState("");

  useEffect(() => {
    disputeEvidenceRef.current = disputeEvidenceAttachments;
  }, [disputeEvidenceAttachments]);

  // Esc closes, and the page behind does not scroll
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !disputeSubmitting) onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [disputeSubmitting, onClose]);

  const resetDisputeFormFields = () => {
    setDisputeReasonPreset("");
    setDisputeReasonOther("");
    setDisputeDescription("");
    setDisputeExpected("");
    setDisputeReceived("");
    setDisputeItemCondition("");
    setDisputePreferredResolution("");
    setDisputeEvidenceAttachments([]);
  };

  const removeEvidenceAttachment = (attachmentId) => {
    setDisputeEvidenceAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
    setDisputeFormError("");
  };

  const handleEvidenceFilesAdd = async (e) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    input.value = "";
    setDisputeFormError("");
    if (!files.length) return;

    const existing = disputeEvidenceRef.current;
    const room = MAX_EVIDENCE_FILES - existing.length;
    if (room <= 0) {
      setDisputeFormError(`You can attach at most ${MAX_EVIDENCE_FILES} images.`);
      return;
    }

    const picked = files.slice(0, room);
    const next = [...existing];
    try {
      for (let i = 0; i < picked.length; i++) {
        const file = picked[i];
        if (!file.type.startsWith("image/")) {
          setDisputeFormError("Evidence must be image files only (JPEG, PNG, WebP, etc.).");
          return;
        }
        if (file.size > MAX_EVIDENCE_FILE_BYTES) {
          setDisputeFormError("Each image must be smaller than 5 MB.");
          return;
        }
        const dataUrl = await readFileAsDataUrl(file);
        next.push({
          id: `ev-${Date.now()}-${i}-${file.name}`,
          name: file.name,
          mime: file.type,
          data_url: dataUrl,
        });
      }
      setDisputeEvidenceAttachments(next);
    } catch {
      setDisputeFormError("Could not read one of the images. Try another file.");
    }
  };

  const submitDispute = async (e) => {
    e.preventDefault();
    setDisputeFormError("");
    if (orderId == null) {
      setDisputeFormError("Invalid order.");
      return;
    }
    let reason = "";
    if (disputeReasonPreset === "other") {
      reason = disputeReasonOther.trim();
      if (!reason) {
        setDisputeFormError("Please enter a short reason.");
        return;
      }
    } else {
      reason = disputeReasonPreset.trim();
    }
    if (!reason) {
      setDisputeFormError("Please select a reason.");
      return;
    }

    const showMismatchFields =
      Boolean(disputeReasonPreset) && !isItemNotReceivedReason(disputeReasonPreset);

    const expected = disputeExpected.trim();
    const received = disputeReceived.trim();
    if (showMismatchFields) {
      if (expected.length < 5) {
        setDisputeFormError("Please describe what you expected (at least 5 characters).");
        return;
      }
      if (received.length < 5) {
        setDisputeFormError("Please describe what you received (at least 5 characters).");
        return;
      }
      if (!disputeItemCondition) {
        setDisputeFormError("Please select the item condition.");
        return;
      }
    }

    const notReceived = isItemNotReceivedReason(disputeReasonPreset);
    const itemReceivedDispute = Boolean(disputeReasonPreset) && !notReceived;
    const preferredResolutionEffective = notReceived
      ? "full_refund"
      : disputePreferredResolution.trim();
    if (!notReceived && !preferredResolutionEffective) {
      setDisputeFormError("Please select your preferred resolution.");
      return;
    }

    const customerNote = disputeDescription.trim();
    if (customerNote.length < 10) {
      setDisputeFormError(
        "Please add your customer note on the product (at least 10 characters)."
      );
      return;
    }

    const evidenceRequired = needsEvidenceFiles(
      disputeReasonPreset,
      disputeItemCondition
    );
    if (evidenceRequired && disputeEvidenceAttachments.length === 0) {
      setDisputeFormError(
        "Please attach at least one image as evidence (files only, under 5 MB each)."
      );
      return;
    }

    const descriptionParts = [];
    if (showMismatchFields) {
      descriptionParts.push(
        `What I expected:\n${expected}`,
        `What I received:\n${received}`,
        `Item condition: ${labelForCondition(disputeItemCondition)}`
      );
    }
    descriptionParts.push(
      `Preferred resolution: ${labelForResolution(preferredResolutionEffective)}`,
      `Customer note on the product:\n${customerNote}`
    );
    const description = descriptionParts.join("\n\n");

    setDisputeSubmitting(true);
    try {
      const metadata = {
        order_route_id: String(orderNumber),
        preferred_resolution: preferredResolutionEffective,
        customer_note_on_product: customerNote,
      };
      if (notReceived) {
        metadata.resolution_locked = "full_refund_not_received";
      }
      if (showMismatchFields) {
        metadata.expected = expected;
        metadata.received = received;
        metadata.item_condition = disputeItemCondition;
      }
      if (itemReceivedDispute && disputeEvidenceAttachments.length > 0) {
        metadata.evidence_attachments = disputeEvidenceAttachments.map((a) => ({
          name: a.name,
          mime: a.mime,
          data_url: a.data_url,
        }));
      }

      const res = await fetch(`${API_BACKEND}/buyer/disputes`, {
        method: "POST",
        credentials: "include",
        headers: buyerAuthHeaders(),
        body: JSON.stringify({
          order_id: orderId,
          reason,
          description,
          source: "customer_order_detail",
          metadata,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDisputeFormError(
          typeof data.error === "string" ? data.error : "Could not create dispute."
        );
        return;
      }
      setDisputeFormError("");
      onClose();
      resetDisputeFormFields();
      const created = data.dispute;
      const ref =
        created && typeof created.dispute_id === "string"
          ? created.dispute_id
          : "";
      onSubmitted(ref
          ? `Dispute ${ref} was submitted. You can track it under Disputes.`
          : "Your dispute was submitted. You can track it under Disputes."
      );
    } catch {
      setDisputeFormError("Could not create dispute. Try again.");
    } finally {
      setDisputeSubmitting(false);
    }
  };

  /** Item received in dispute context = not the "Item not received" reason (evidence only then). */
  const showMismatchFieldsUi =
    Boolean(disputeReasonPreset) && !isItemNotReceivedReason(disputeReasonPreset);
  const evidenceSectionVisible = showMismatchFieldsUi;
  const evidenceRequiredUi =
    evidenceSectionVisible &&
    needsEvidenceFiles(disputeReasonPreset, disputeItemCondition);

  if (typeof document === "undefined") return null;

  // Portal: the detail sheet is transformed on small screens, which would trap a fixed overlay
  return createPortal(
    <div
      className="act-dm"
      role="presentation"
      onClick={() => !disputeSubmitting && onClose()}
    >
      <div
        className="act-dm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="act-dm-dispute-title"
        onClick={(ev) => ev.stopPropagation()}
      >
        <h2 id="act-dm-dispute-title" className="act-dm-modal__title">
          Open a dispute
        </h2>
        <p className="act-dm-modal__hint">
          Order #{orderNumber}. Your answers are stored with the dispute for support
          and the vendor.
        </p>
        <form className="act-dm-dispute-form" onSubmit={(e) => void submitDispute(e)}>
          <label className="act-dm-dispute-label" htmlFor="act-dm-dispute-reason">
            Reason
          </label>
          <select
            id="act-dm-dispute-reason"
            className="act-dm-dispute-input"
            value={disputeReasonPreset}
            onChange={(e) => {
              const v = e.target.value;
              const wasNotReceived = isItemNotReceivedReason(disputeReasonPreset);
              setDisputeReasonPreset(v);
              if (isItemNotReceivedReason(v)) {
                setDisputeExpected("");
                setDisputeReceived("");
                setDisputeItemCondition("");
                setDisputePreferredResolution("full_refund");
                setDisputeEvidenceAttachments([]);
              } else if (wasNotReceived) {
                setDisputePreferredResolution("");
              }
            }}
            required
          >
            {DISPUTE_REASON_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {disputeReasonPreset === "other" ? (
            <>
              <label className="act-dm-dispute-label" htmlFor="act-dm-dispute-reason-custom">
                Describe your reason
              </label>
              <input
                id="act-dm-dispute-reason-custom"
                type="text"
                className="act-dm-dispute-input"
                placeholder="Short summary"
                value={disputeReasonOther}
                onChange={(e) => setDisputeReasonOther(e.target.value)}
              />
            </>
          ) : null}

          {showMismatchFieldsUi ? (
            <>
              <label className="act-dm-dispute-label" htmlFor="act-dm-dispute-expected">
                What you expected
              </label>
              <textarea
                id="act-dm-dispute-expected"
                className="act-dm-dispute-textarea act-dm-dispute-textarea--short"
                rows={3}
                placeholder="Short notes: size, colour, model, or what the listing promised."
                value={disputeExpected}
                onChange={(e) => setDisputeExpected(e.target.value)}
              />

              <label className="act-dm-dispute-label" htmlFor="act-dm-dispute-received">
                What you got
              </label>
              <textarea
                id="act-dm-dispute-received"
                className="act-dm-dispute-textarea act-dm-dispute-textarea--short"
                rows={3}
                placeholder="Short notes: what arrived and how it differs from what you expected."
                value={disputeReceived}
                onChange={(e) => setDisputeReceived(e.target.value)}
              />

              <label className="act-dm-dispute-label" htmlFor="act-dm-dispute-condition">
                Item condition
              </label>
              <select
                id="act-dm-dispute-condition"
                className="act-dm-dispute-input"
                value={disputeItemCondition}
                onChange={(e) => setDisputeItemCondition(e.target.value)}
              >
                {ITEM_CONDITION_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </>
          ) : isItemNotReceivedReason(disputeReasonPreset) ? (
            <p className="act-dm-dispute-help act-dm-dispute-help--standalone">
              For &ldquo;Item not received&rdquo;, resolution is <strong>full refund</strong> only.
              Add your customer note below. Photo evidence does not apply (you did not receive the
              item).
            </p>
          ) : null}

          {isItemNotReceivedReason(disputeReasonPreset) ? (
            <div className="act-dm-dispute-resolution-fixed" role="status">
              <span className="act-dm-dispute-label">Preferred resolution</span>
              <p className="act-dm-dispute-resolution-fixed__value">
                Full refund <span className="act-dm-dispute-resolution-fixed__note">(only option)</span>
              </p>
            </div>
          ) : (
            <>
              <label className="act-dm-dispute-label" htmlFor="act-dm-dispute-resolution">
                Preferred resolution
              </label>
              <select
                id="act-dm-dispute-resolution"
                className="act-dm-dispute-input"
                value={disputePreferredResolution}
                onChange={(e) => setDisputePreferredResolution(e.target.value)}
              >
                {PREFERRED_RESOLUTION_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </>
          )}

          <label className="act-dm-dispute-label" htmlFor="act-dm-dispute-desc">
            Customer note on the product <span className="act-dm-dispute-required">(required)</span>
          </label>
          <textarea
            id="act-dm-dispute-desc"
            className="act-dm-dispute-textarea"
            rows={3}
            required
            minLength={10}
            placeholder="Describe the product and what went wrong (at least 10 characters)."
            value={disputeDescription}
            onChange={(e) => setDisputeDescription(e.target.value)}
          />

          {evidenceSectionVisible ? (
            <fieldset className="act-dm-dispute-fieldset">
              <legend className="act-dm-dispute-legend">Evidence (images only)</legend>
              <p className="act-dm-dispute-help">
                {evidenceRequiredUi ? (
                  <>
                    <strong>Required:</strong> attach at least one image (each under 5 MB).
                    Previews appear below.
                  </>
                ) : (
                  <>
                    Optional: attach images if helpful (each under 5 MB, up to{" "}
                    {MAX_EVIDENCE_FILES} files). Files only.
                  </>
                )}
              </p>
              <label className="act-dm-dispute-label" htmlFor="act-dm-dispute-evidence-files">
                Add images
              </label>
              <input
                id="act-dm-dispute-evidence-files"
                type="file"
                className="act-dm-dispute-file"
                accept="image/*"
                multiple
                onChange={(e) => void handleEvidenceFilesAdd(e)}
              />
              {disputeEvidenceAttachments.length ? (
                <ul className="act-dm-evidence-preview-list" aria-label="Attached evidence previews">
                  {disputeEvidenceAttachments.map((a) => (
                    <li key={a.id} className="act-dm-evidence-preview-item">
                      <div className="act-dm-evidence-preview-frame">
                        <Image
                          src={a.data_url}
                          alt={`Preview: ${a.name}`}
                          className="act-dm-evidence-preview-img"
                          unoptimized
                          width={400}
                          height={400}
                        />
                      </div>
                      <span className="act-dm-evidence-preview-name">{a.name}</span>
                      <button
                        type="button"
                        className="act-dm-evidence-preview-remove"
                        onClick={() => removeEvidenceAttachment(a.id)}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </fieldset>
          ) : null}

          {disputeFormError ? (
            <p className="act-dm-dispute-inline-error" role="alert">
              {disputeFormError}
            </p>
          ) : null}

          <div className="act-dm-modal__actions">
            <button
              type="button"
              className="act-dm-btn act-dm-btn--muted"
              disabled={disputeSubmitting}
              onClick={() => onClose()}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="act-dm-btn act-dm-btn--primary"
              disabled={disputeSubmitting}
            >
              {disputeSubmitting ? "Submitting…" : "Submit dispute"}
            </button>
          </div>
        </form>
      </div>
    </div>
  , document.body);
}
