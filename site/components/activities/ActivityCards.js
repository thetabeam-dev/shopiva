/**
 * Activity Cards
 *
 * Card formats for the Activities lists (orders, returns, disputes), laid out as
 * dashboard cards: reference + status badge, main content, labelled facts and a
 * "See details" button that opens the matching detail panel.
 *
 * @module components/activities/ActivityCards
 */

import { formatDisplayDate } from "../../lib/formatDisplayDate";
import { describeOrderDate, orderStatusLabel } from "../../lib/buyerActivities";
import { disputeThemeFor } from "../../lib/orderDetailUi";
import { formatNaira } from "../../app/orders/orderDemoData";
import Image from "next/image";

// ============================================================================
// ORDER CARD
// ============================================================================

/**
 * @param {Object} props
 * @param {object} props.order - Card model from `useBuyerOrders`
 * @param {boolean} [props.selected] - Whether this order is open in the detail panel
 * @param {(id: string) => void} props.onOpen - Opens the order detail panel
 * @returns {JSX.Element}
 */
export function OrderCard({ order, selected = false, onOpen }) {
  const dateInfo = describeOrderDate(order);

  return (
    <div className={`act-card${selected ? " is-selected" : ""}`} id={`order-${order.id}`}>
      <div className="act-card__head">
        <span className="act-card__ref">Order #{order.orderNo}</span>
        <span
          className={`act-badge act-badge--${order.status}`}
          aria-label={`Status: ${orderStatusLabel(order.status)}`}
        >
          {orderStatusLabel(order.status)}
        </span>
      </div>

      <div className="act-card__main">
        <Image className="act-card__thumb" src={order.thumb} alt="" width={64} height={64} unoptimized />
        <div className="act-card__text">
          <p className="act-card__title">{order.title}</p>
          {order.variation ? <p className="act-card__note">Variation: {order.variation}</p> : null}
        </div>
      </div>

      <dl className="act-card__facts">
        <div className="act-fact">
          <dt>Quantity</dt>
          <dd>{order.qty}</dd>
        </div>
        <div className="act-fact">
          <dt>{dateInfo.label}</dt>
          <dd>{dateInfo.value}</dd>
        </div>
      </dl>

      <div className="act-card__foot">
        <button
          type="button"
          className="act-card__action"
          aria-expanded={selected}
          onClick={() => onOpen(order.id)}
        >
          See details
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// RETURN CARD
// ============================================================================

/**
 * @param {Object} props
 * @param {object} props.item - Card model from `useBuyerReturns`
 * @param {boolean} [props.selected] - Whether this return is open in the detail panel
 * @param {(id: string) => void} props.onOpen - Opens the return detail panel
 * @returns {JSX.Element}
 */
export function ReturnCard({ item, selected = false, onOpen }) {
  return (
    <div className={`act-card${selected ? " is-selected" : ""}`} id={`return-${item.id}`}>
      <div className="act-card__head">
        <span className="act-card__ref">Return #{item.returnNo}</span>
        <span
          className="act-badge"
          style={{ backgroundColor: item.theme.bg, color: item.theme.text }}
          aria-label={`Status: ${item.theme.label}`}
        >
          {item.theme.label}
        </span>
      </div>

      <div className="act-card__main">
        <Image className="act-card__thumb" src={item.thumb} alt="" width={64} height={64} unoptimized />
        <div className="act-card__text">
          <p className="act-card__title">{item.title}</p>
          {item.orderNo ? <p className="act-card__note">Order #{item.orderNo}</p> : null}
        </div>
      </div>

      <dl className="act-card__facts">
        <div className="act-fact">
          <dt>Quantity</dt>
          <dd>{item.qty}</dd>
        </div>
        <div className="act-fact">
          <dt>Value</dt>
          <dd>{formatNaira(item.amount)}</dd>
        </div>
        <div className="act-fact">
          <dt>Requested</dt>
          <dd>{item.dateIso ? formatDisplayDate(item.dateIso) : "—"}</dd>
        </div>
      </dl>

      <div className="act-card__foot">
        <button
          type="button"
          className="act-card__action"
          aria-expanded={selected}
          onClick={() => onOpen(item.id)}
        >
          See details
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// DISPUTE CARD
// ============================================================================

/**
 * @param {Object} props
 * @param {object} props.dispute - Card model from `useBuyerDisputes`
 * @param {boolean} [props.selected] - Whether this dispute is open in the detail panel
 * @param {(id: string) => void} props.onOpen - Opens the dispute detail panel
 * @returns {JSX.Element}
 */
export function DisputeCard({ dispute, selected = false, onOpen }) {
  const theme = disputeThemeFor(dispute.statusKey);

  return (
    <div className={`act-card${selected ? " is-selected" : ""}`} id={`dispute-${dispute.id}`}>
      <div className="act-card__head">
        <span className="act-card__ref">Dispute #{dispute.ref}</span>
        <span
          className="act-badge"
          style={{ backgroundColor: theme.bg, color: theme.text }}
          aria-label={`Status: ${theme.label}`}
        >
          {theme.label}
        </span>
      </div>

      <div className="act-card__main">
        <Image className="act-card__thumb" src={dispute.thumb} alt="" width={64} height={64} unoptimized />
        <div className="act-card__text">
          <p className="act-card__title">{dispute.title}</p>
          <p className="act-card__note">Order #{dispute.orderNo || "—"}</p>
        </div>
      </div>

      <dl className="act-card__facts">
        <div className="act-fact">
          <dt>Opened</dt>
          <dd>{dispute.createdAt ? formatDisplayDate(dispute.createdAt) : "—"}</dd>
        </div>
        <div className="act-fact">
          <dt>Updated</dt>
          <dd>{dispute.updatedAt ? formatDisplayDate(dispute.updatedAt) : "—"}</dd>
        </div>
      </dl>

      <div className="act-card__foot">
        <button
          type="button"
          className="act-card__action"
          aria-expanded={selected}
          onClick={() => onOpen(dispute.id)}
        >
          See details
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// EMPTY STATE
// ============================================================================

/**
 * @param {Object} props
 * @param {string} props.message
 * @param {"status"|"alert"} [props.role]
 * @returns {JSX.Element}
 */
export function ActivityEmpty({ message, role = "status" }) {
  return (
    <p className="act-empty" role={role}>
      {message}
    </p>
  );
}
