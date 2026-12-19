"use client";

/**
 * Order Status Bar Component
 *
 * The buyer's action bar pinned to the bottom of the order detail, like the mobile app:
 * one button, coloured by the fulfilment status, labelled with what happens next
 * ("Order shipped", "Release Funds To Complete Order", "Confirm delivery", ...).
 * Confirming delivery and releasing funds run on the site through the same socket
 * events the app uses.
 *
 * @module components/activities/OrderStatusBar
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { IoInformationCircleOutline } from "react-icons/io5";
import { ACTIVITY_UPDATE_EVENT } from "../../lib/activitySocket";
import { emitChatSocketAck } from "../../lib/chatSocket";
import { buyerActionLabel, DEFAULT_STATUS_THEME, releaseCountdownLabel, STATUS_THEME } from "../../lib/orderDetailUi";
import { getCookie } from "../../reusables/shopBackendAuth";
import { DETAIL_KINDS, useActivityDetail } from "./ActivityDetailContext";
import "./assets/status-bar.css";

// ============================================================================
// HELPERS
// ============================================================================

function customerIdFromCookie() {
  const token = getCookie("customer_secret");
  if (!token) return null;
  try {
    const raw = (token.split(".")[1] || "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = raw + "=".repeat((4 - (raw.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    const id = Number(payload?.id ?? payload?.userId);
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function refreshOrders() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ACTIVITY_UPDATE_EVENT, { detail: { kinds: ["order"] } }));
}

/**
 * Body of the pop-up opened by the button (app wording, adapted where the app does the work)
 * @param {Record<string, any>} detail - Order detail model
 * @param {string} label - Button label
 * @param {string} themeLabel - Status label from the theme
 * @returns {string}
 */
function infoBody(detail, label, themeLabel) {
  switch (detail.statusKey) {
    case "unpaid":
      return "This order is awaiting the vendor to set the shipping fee. You can pay once it is set.";
    case "order_accepted":
      if (detail.awaitingPayment) return "Open this order in the DeeDyte app to pay from your wallet.";
      break;
    case "order_cancelled":
      return "This order has been cancelled. No further actions are available.";
    case "order_rejected":
      return "The vendor rejected this order. No further actions are available.";
    case "payment_received":
      return "Payment was received. The vendor needs to accept or reject this order before fulfilment can begin.";
    default:
      break;
  }
  return `${label}. No action is available for you at this step. The current status is "${themeLabel}".`;
}

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {Record<string, any>} props.detail - Order detail model
 * @returns {JSX.Element}
 */
export default function OrderStatusBar({ detail }) {
  const router = useRouter();
  const { openDetail } = useActivityDetail();
  const [infoOpen, setInfoOpen] = useState(false);
  const [confirmKind, setConfirmKind] = useState(/** @type {null | "delivery" | "release"} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const theme = STATUS_THEME[detail.statusKey] || DEFAULT_STATUS_THEME;
  const label = buyerActionLabel(detail.statusKey, {
    awaitingPayment: detail.awaitingPayment,
    isPickup: detail.isPickup,
  });
  const confirmed = detail.statusKey === "order_confirmed";
  const delivered = detail.statusKey === "order_delivered";

  useEffect(() => {
    if (!confirmed) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [confirmed]);

  useEffect(() => {
    if (!infoOpen && !confirmKind) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!busy) {
          setInfoOpen(false);
          setConfirmKind(null);
          setError("");
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [infoOpen, confirmKind, busy]);

  const closeConfirm = () => {
    if (busy) return;
    setConfirmKind(null);
    setError("");
  };

  const onConfirmDelivery = async () => {
    const orderId = Number(detail.orderId ?? detail.id);
    if (!Number.isFinite(orderId) || orderId <= 0) {
      setError("This order could not be confirmed.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const actorId = customerIdFromCookie();
      const response = await emitChatSocketAck("order_confirmed", {
        order_id: orderId,
        event_type: "confirmation",
        stage: "order_confirmed",
        actor_type: "customer",
        actor_id: actorId,
        outcome: "success",
        recipient: detail.shop?.ownerId ?? null,
        meta: JSON.stringify({
          receivedAllItems: true,
          itemsInGoodCondition: true,
        }),
      });
      if (!response?.success) {
        setError(response?.message || "Could not confirm delivery. Please try again.");
        return;
      }
      setConfirmKind(null);
      refreshOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm delivery. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const onReleaseFunds = async () => {
    const orderId = Number(detail.orderId ?? detail.id);
    if (!Number.isFinite(orderId) || orderId <= 0) {
      setError("Funds could not be released for this order.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await emitChatSocketAck("order_release_funds", { order_id: orderId });
      if (!response?.success) {
        setError(response?.message || "Could not release funds. Please try again.");
        return;
      }
      setConfirmKind(null);
      refreshOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not release funds. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const onPress = () => {
    if (detail.statusKey === "order_disputed" && detail.dispute?.id) {
      openDetail(DETAIL_KINDS.dispute, detail.dispute.id);
      router.push("/activities/disputes");
      return;
    }
    if (delivered) {
      setError("");
      setConfirmKind("delivery");
      return;
    }
    if (confirmed) {
      setError("");
      setConfirmKind("release");
      return;
    }
    setInfoOpen(true);
  };

  const confirmTitle = confirmKind === "release" ? "Release funds?" : "Confirm delivery";
  const confirmBody =
    confirmKind === "release"
      ? "The vendor will receive payment for this order and it will be marked as completed. Only do this if you are happy with your order."
      : "Confirm that you received this order. After that you can release the funds to the vendor.";
  const confirmAction = confirmKind === "release" ? "Release funds" : "Confirm delivery";

  return (
    <>
      <button
        type="button"
        className="act-sb-btn"
        style={{ backgroundColor: theme.dot }}
        onClick={onPress}
        disabled={busy}
      >
        <span className="act-sb-btn__label">{busy && (delivered || confirmed) ? (confirmed ? "Releasing funds…" : "Confirming…") : label}</span>
        {confirmed && !busy ? (
          <span className="act-sb-btn__sub">{releaseCountdownLabel(detail.releaseAtMs, nowMs)}</span>
        ) : null}
      </button>

      {infoOpen && typeof document !== "undefined"
        ? createPortal(
            <div className="act-sb-modal" role="presentation" onClick={() => setInfoOpen(false)}>
              <div
                className="act-sb-modal__card"
                role="dialog"
                aria-modal="true"
                aria-labelledby="act-sb-title"
                onClick={(e) => e.stopPropagation()}
              >
                <IoInformationCircleOutline size={44} color={theme.dot} aria-hidden="true" />
                <h3 id="act-sb-title" className="act-sb-modal__title">
                  {theme.label}
                </h3>
                <p className="act-sb-modal__body">{infoBody(detail, label, theme.label)}</p>
                <button
                  type="button"
                  className="act-sb-modal__ok"
                  style={{ backgroundColor: theme.dot }}
                  onClick={() => setInfoOpen(false)}
                >
                  OK
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}

      {confirmKind && typeof document !== "undefined"
        ? createPortal(
            <div className="act-sb-modal" role="presentation" onClick={closeConfirm}>
              <div
                className="act-sb-modal__card"
                role="dialog"
                aria-modal="true"
                aria-labelledby="act-sb-confirm-title"
                onClick={(e) => e.stopPropagation()}
              >
                <IoInformationCircleOutline size={44} color={theme.dot} aria-hidden="true" />
                <h3 id="act-sb-confirm-title" className="act-sb-modal__title">
                  {confirmTitle}
                </h3>
                <p className="act-sb-modal__body">{confirmBody}</p>
                {error ? <p className="act-sb-modal__error">{error}</p> : null}
                <div className="act-sb-modal__actions">
                  <button type="button" className="act-sb-modal__cancel" onClick={closeConfirm} disabled={busy}>
                    Not yet
                  </button>
                  <button
                    type="button"
                    className="act-sb-modal__ok"
                    style={{ backgroundColor: theme.dot }}
                    onClick={() => void (confirmKind === "release" ? onReleaseFunds() : onConfirmDelivery())}
                    disabled={busy}
                  >
                    {busy ? "Please wait…" : confirmAction}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
