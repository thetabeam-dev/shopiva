"use client";

/**
 * Order Detail Panel Component
 *
 * Detail for the order selected in the Orders list. It follows the mobile app's order
 * screen section by section: summary hero, order progress, delivery address, escrow
 * summary, items, payment and shop.
 *
 * @module components/activities/OrderDetailPanel
 */

import { IoCallOutline } from "react-icons/io5";
import { useBuyerOrderDetail } from "../../lib/buyerActivities";
import { PAY_THEME } from "../../lib/orderDetailUi";
import { StatusPill } from "./DetailParts";
import DetailSheet from "./DetailSheet";
import OrderDetailSections from "./OrderDetailSections";
import OrderStatusBar from "./OrderStatusBar";

/**
 * @param {Object} props
 * @param {string} props.id - Selected order id
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
export default function OrderDetailPanel({ id, onClose }) {
  const { loading, detail } = useBuyerOrderDetail(id);

  const payTheme = detail ? PAY_THEME[detail.payKey] || PAY_THEME.unpaid : PAY_THEME.unpaid;

  return (
    <DetailSheet
      title={`Order #${detail ? detail.number : id}`}
      pill={detail ? <StatusPill theme={payTheme} /> : null}
      loading={loading}
      failed={!detail}
      failedMessage="Could not load this order."
      onClose={onClose}
      footer={detail ? <OrderStatusBar detail={detail} /> : null}
    >
      {detail ? (
        <>
          <OrderDetailSections
            detail={detail}
            shopActions={
              <>
                {detail.shop.phone ? (
                  <a className="act-od-btn act-od-btn--outline" href={`tel:${detail.shop.phone}`}>
                    <IoCallOutline size={18} aria-hidden="true" />
                    Call shop
                  </a>
                ) : null}
              </>
            }
          />
        </>
      ) : null}
    </DetailSheet>
  );
}
