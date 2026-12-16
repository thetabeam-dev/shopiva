"use client";

/**
 * Order Detail Sections Component
 *
 * The sections of the mobile app's order screen, in the app's order: summary hero, order
 * progress, delivery / pickup, escrow summary, items, payment and shop. Shared by the
 * Activities order panel and the full order page so both read the same way.
 *
 * @module components/activities/OrderDetailSections
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  IoBusinessOutline,
  IoCalendarOutline,
  IoCubeOutline,
  IoPricetagOutline,
} from "react-icons/io5";
import {
  DEFAULT_STATUS_THEME,
  STATUS_THEME,
  buyerTurnHint,
  describeOrderProgress,
} from "../../lib/orderDetailUi";
import { formatNaira } from "../../app/orders/orderDemoData";
import { DETAIL_KINDS, useActivityDetail } from "./ActivityDetailContext";
import {
  CancelledBanner,
  DetailHero,
  EscrowCard,
  ItemsCard,
  MoneyRow,
  PlaceCard,
  ShopCard,
  SummaryActions,
} from "./DetailParts";
import OpenDisputeModal from "./OpenDisputeModal";
import OrderProgress from "./OrderProgress";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Statuses after which the app lets the buyer raise a dispute */
const DISPUTE_ALLOWED_STATUSES = new Set(["order_delivered", "order_confirmed"]);

/** Statuses where the escrow card shows no cancel / dispute buttons */
const NO_ACTION_STATUSES = new Set(["order_cancelled", "order_completed", "order_rejected"]);

const MSG_CANNOT_RAISE =
  "You can raise a dispute after the vendor marks the order delivered, and until you release funds.";
const MSG_CANNOT_CANCEL_COMPLETED =
  "Funds have already been released. This order can no longer be cancelled.";
const MSG_CANNOT_CANCEL_DELIVERED =
  "This order has already been delivered. If there is an issue with the item, please raise a dispute instead.";
const MSG_CANCEL_IN_APP =
  "Cancelling an order is done in the DeeDyte app, where any refund or restocking fee is shown before you confirm.";


/**
 * @param {Object} props
 * @param {object} props.detail - Order detail model from `useBuyerOrderDetail`
 * @param {React.ReactNode} [props.shopActions] - Buttons shown inside the shop card
 * @returns {JSX.Element}
 */
export default function OrderDetailSections({ detail, shopActions = null }) {
  const router = useRouter();
  const { openDetail } = useActivityDetail();
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [raised, setRaised] = useState(false);
  const [notice, setNotice] = useState("");

  const statusTheme = STATUS_THEME[detail.statusKey] || DEFAULT_STATUS_THEME;
  const pay = detail.payment;

  const hasDispute = Boolean(detail.dispute) || raised;
  const showActions = !NO_ACTION_STATUSES.has(detail.statusKey);

  /** The app's "Cancel order" button: explains when it is not possible, otherwise points to the app */
  const onCancel = () => {
    if (detail.statusKey === "order_completed") setNotice(MSG_CANNOT_CANCEL_COMPLETED);
    else if (detail.statusKey === "order_delivered") setNotice(MSG_CANNOT_CANCEL_DELIVERED);
    else setNotice(MSG_CANCEL_IN_APP);
  };

  /** The app's "Raise dispute" / "View dispute" button */
  const onDispute = () => {
    if (detail.dispute?.id) {
      openDetail(DETAIL_KINDS.dispute, detail.dispute.id);
      router.push("/activities/disputes");
      return;
    }
    if (raised) {
      router.push("/activities/disputes");
      return;
    }
    if (!DISPUTE_ALLOWED_STATUSES.has(detail.statusKey)) {
      setNotice(MSG_CANNOT_RAISE);
      return;
    }
    setNotice("");
    setDisputeOpen(true);
  };

  const actions = [];
  if (detail.statusKey !== "order_disputed" && detail.statusKey !== "order_confirmed") {
    actions.push({ key: "cancel", label: "Cancel order", tone: "cancel", onClick: onCancel });
  }
  actions.push({
    key: "dispute",
    label: hasDispute ? "View dispute" : "Raise dispute",
    tone: hasDispute ? "secondary" : "raise",
    onClick: onDispute,
  });

  return (
    <>
      <DetailHero
        referenceLabel="Order Reference"
        reference={detail.reference}
        total={pay.total}
        createdAt={detail.createdAt}
        theme={statusTheme}
        tip={buyerTurnHint(detail.statusKey, detail.awaitingPayment)}
      />

      <OrderProgress
        title="Order progress"
        subtitle="Track where your order is right now"
        progress={describeOrderProgress(detail.statusKey, detail.isPickup)}
        stoppedNote={`This order is ${statusTheme.label.toLowerCase()}.`}
      />

      <PlaceCard
        title={detail.isPickup ? "Pickup Location" : "Delivery Address"}
        text={detail.delivery.address}
        rows={[
          {
            icon: IoCubeOutline,
            label: detail.isPickup ? "Fulfillment" : "Shipping Method",
            value: detail.delivery.method,
          },
          {
            icon: IoCalendarOutline,
            label: detail.isPickup ? "Ready window" : "Estimated Delivery",
            value: detail.delivery.eta,
          },
          ...(detail.isPickup
            ? []
            : [
                {
                  icon: IoPricetagOutline,
                  label: "Courier contact / logistics contact",
                  value: detail.delivery.courier,
                },
              ]),
          ...(!detail.isPickup && detail.delivery.pickupStation
            ? [{ icon: IoBusinessOutline, label: "Pickup station", value: detail.delivery.pickupStation }]
            : []),
        ]}
      />

      {detail.showEscrowCard ? (
        <EscrowCard escrow={detail.escrow}>
          {detail.cancelled ? <CancelledBanner message={detail.cancelMessage} /> : null}
          {showActions ? <SummaryActions actions={actions} notice={notice} /> : null}
        </EscrowCard>
      ) : null}

      <ItemsCard lines={detail.lines} />

      <div className="act-od-card">
        <p className="act-od-label">Payment</p>
        <MoneyRow
          label="Subtotal"
          value={formatNaira(pay.discount > 0 ? Math.max(0, pay.subtotal - pay.discount) : pay.subtotal)}
          slashFrom={pay.discount > 0 ? pay.subtotal : 0}
          muted
        />
        <MoneyRow label="Escrow Fee" value={formatNaira(pay.escrowFee)} muted />
        {pay.discount > 0 ? (
          <MoneyRow
            label={pay.promoLabel ? `Discount (${pay.promoLabel})` : "Discount"}
            value={`-${formatNaira(pay.discount)}`}
            muted
          />
        ) : null}
        <MoneyRow
          label="Shipping Cost"
          value={
            pay.shippingPending
              ? "Pending"
              : pay.subsidy > 0 && pay.shipping - pay.subsidy <= 0
                ? "Free"
                : formatNaira(Math.max(0, pay.shipping - pay.subsidy))
          }
          slashFrom={!pay.shippingPending && pay.subsidy > 0 ? pay.shipping : 0}
          muted
        />
        <div className="act-od-divider" />
        <MoneyRow
          label="Total"
          value={formatNaira(pay.total)}
          slashFrom={pay.discount > 0 || pay.subsidy > 0 ? pay.totalBefore : 0}
          bold
        />
      </div>
      <ShopCard shop={detail.shop}>{shopActions}</ShopCard>

      {disputeOpen ? (
        <OpenDisputeModal
          orderId={detail.orderId}
          orderNumber={detail.number}
          onClose={() => setDisputeOpen(false)}
          onSubmitted={(message) => {
            setDisputeOpen(false);
            setRaised(true);
            setNotice(message);
          }}
        />
      ) : null}
    </>
  );
}
