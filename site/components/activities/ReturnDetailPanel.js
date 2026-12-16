"use client";

/**
 * Return Detail Panel Component
 *
 * Detail for the return selected in the Returns list. It follows the mobile app's return
 * screen section by section: summary hero, return progress, delivery address, return
 * summary, shop, items and payment.
 *
 * @module components/activities/ReturnDetailPanel
 */

import { useState } from "react";
import { IoCalendarOutline, IoCubeOutline, IoPricetagOutline } from "react-icons/io5";
import { useBuyerReturnDetail } from "../../lib/buyerActivities";
import { describeReturnProgress, returnTurnHint } from "../../lib/orderDetailUi";
import { formatNaira } from "../../app/orders/orderDemoData";
import {
  CancelledBanner,
  DetailHero,
  ItemsCard,
  MoneyRow,
  PlaceCard,
  ShopCard,
  StatusPill,
  SummaryActions,
} from "./DetailParts";
import DetailSheet from "./DetailSheet";
import OrderProgress from "./OrderProgress";

// ============================================================================
// CONSTANTS
// ============================================================================

const MSG_CANNOT_CANCEL_DELIVERED =
  "This return has already been delivered. If there is an issue with the item, please raise a dispute instead.";
const MSG_CANCEL_IN_APP =
  "Cancelling a return is done in the DeeDyte app, where any fee is shown before you confirm.";

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {string} props.id - Selected return id
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
export default function ReturnDetailPanel({ id, onClose }) {
  const { loading, detail } = useBuyerReturnDetail(id);
  const [notice, setNotice] = useState("");

  /** The app's "Cancel return" button: explains when it is not possible, otherwise points to the app */
  const onCancel = () => {
    setNotice(detail?.statusKey === "return_delivered" ? MSG_CANNOT_CANCEL_DELIVERED : MSG_CANCEL_IN_APP);
  };

  return (
    <DetailSheet
      title={`Return #${detail ? detail.number : id}`}
      pill={detail ? <StatusPill theme={detail.theme} /> : null}
      loading={loading}
      failed={!detail}
      failedMessage="Could not load this return."
      onClose={onClose}
    >
      {detail ? (
        <>
          <DetailHero
            referenceLabel="Return Reference"
            reference={detail.reference}
            total={detail.payment.total}
            createdAt={detail.createdAt}
            theme={detail.theme}
            tip={returnTurnHint(detail.statusKey)}
          />

          <OrderProgress
            title="Return progress"
            subtitle="Track where your return is right now"
            progress={describeReturnProgress(detail.statusKey)}
            stoppedNote={`This return is ${detail.theme.label.toLowerCase()}.`}
          />

          <PlaceCard
            title="Delivery Address"
            text={detail.delivery.address}
            rows={[
              { icon: IoCubeOutline, label: "Shipping Method", value: detail.delivery.method },
              { icon: IoCalendarOutline, label: "Estimated Delivery", value: detail.delivery.eta },
              { icon: IoPricetagOutline, label: "Tracking Number", value: detail.delivery.tracking },
            ]}
          />

          {detail.showSummary ? (
            <div className="act-od-card">
              <p className="act-od-label">Return summary</p>
              {detail.cancelled ? <CancelledBanner message={detail.cancelMessage} /> : null}
              {!detail.cancelled ? (
                <SummaryActions
                  actions={[{ key: "cancel", label: "Cancel return", tone: "cancel", onClick: onCancel }]}
                  notice={notice}
                />
              ) : null}
            </div>
          ) : null}

          <ShopCard shop={detail.shop} subtitle="Your seller" />

          <ItemsCard lines={detail.lines} />

          <div className="act-od-card">
            <p className="act-od-label">Payment</p>
            <MoneyRow label="Subtotal" value={formatNaira(detail.payment.subtotal)} muted />
            {detail.payment.shipping > 0 ? (
              <MoneyRow label="Shipping Cost" value={formatNaira(detail.payment.shipping)} muted />
            ) : null}
            <div className="act-od-divider" />
            <MoneyRow label="Total" value={formatNaira(detail.payment.total)} bold />
          </div>

        </>
      ) : null}
    </DetailSheet>
  );
}
