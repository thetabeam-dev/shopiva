"use client";

/**
 * Order Status Bar Component
 *
 * The buyer's action bar pinned to the bottom of the order detail, like the mobile app:
 * one button, coloured by the fulfilment status, labelled with what happens next
 * ("Order shipped", "Release Funds To Complete Order", "Confirm delivery", ...).
 * Paying, confirming delivery and releasing funds run in the DeeDyte app (wallet and
 * realtime escrow), so on the web those presses open the same status pop-up the app uses
 * for steps with no action, with the instruction. "View dispute" opens the dispute.
 *
 * @module components/activities/OrderStatusBar
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { IoInformationCircleOutline } from "react-icons/io5";
import { buyerActionLabel, DEFAULT_STATUS_THEME, releaseCountdownLabel, STATUS_THEME } from "../../lib/orderDetailUi";
import { DETAIL_KINDS, useActivityDetail } from "./ActivityDetailContext";
import "./assets/status-bar.css";

// ============================================================================
// HELPERS
// ============================================================================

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
    case "order_delivered":
      return "Open this order in the DeeDyte app to confirm that you received it. If something is wrong, raise a dispute instead.";
    case "order_confirmed":
      return "Open this order in the DeeDyte app to release the funds to the vendor now. Otherwise they are released automatically when the countdown ends.";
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
  const [nowMs, setNowMs] = useState(() => Date.now());

  const theme = STATUS_THEME[detail.statusKey] || DEFAULT_STATUS_THEME;
  const label = buyerActionLabel(detail.statusKey, {
    awaitingPayment: detail.awaitingPayment,
    isPickup: detail.isPickup,
  });
  const confirmed = detail.statusKey === "order_confirmed";

  // The release countdown ticks every second
  useEffect(() => {
    if (!confirmed) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [confirmed]);

  // Esc closes the pop-up (and must not close the detail behind it)
  useEffect(() => {
    if (!infoOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setInfoOpen(false);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [infoOpen]);

  const onPress = () => {
    if (detail.statusKey === "order_disputed" && detail.dispute?.id) {
      openDetail(DETAIL_KINDS.dispute, detail.dispute.id);
      router.push("/activities/disputes");
      return;
    }
    setInfoOpen(true);
  };

  return (
    <>
      <button
        type="button"
        className="act-sb-btn"
        style={{ backgroundColor: theme.dot }}
        onClick={onPress}
      >
        <span className="act-sb-btn__label">{label}</span>
        {confirmed ? (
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
    </>
  );
}
