"use client";

/**
 * Detail Parts
 *
 * Building blocks shared by the order, return and dispute detail panels. They are the
 * website versions of the mobile app's detail cards (summary hero, delivery card,
 * items, payment rows, shop card), so every activity looks like the app.
 *
 * @module components/activities/DetailParts
 */

import {
  IoCalendarOutline,
  IoCloseCircleOutline,
  IoInformationCircleOutline,
  IoCubeOutline,
  IoLocation,
  IoStorefrontOutline,
} from "react-icons/io5";
import { formatNaira } from "../../lib/vendorCart";
import { initialsOf } from "../../lib/orderDetailUi";
import Image from "next/image";

// ============================================================================
// HELPERS
// ============================================================================

/**
 * "Dec 16, 2026 • 7:38 PM"
 * @param {string|null} value
 * @returns {string}
 */
export function formatOrderDateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "—";
  const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day} • ${time}`;
}

// ============================================================================
// SMALL PARTS
// ============================================================================

/**
 * Coloured status pill (dot + label)
 * @param {Object} props
 * @param {{ bg: string, text: string, dot?: string, label: string }} props.theme
 * @param {string} [props.label]
 * @returns {JSX.Element}
 */
export function StatusPill({ theme, label }) {
  return (
    <span className="act-od-pill" style={{ backgroundColor: theme.bg, color: theme.text }}>
      <span className="act-od-pill__dot" style={{ backgroundColor: theme.dot || theme.text }} />
      {label ?? theme.label}
    </span>
  );
}

/** Icon + label + value row inside a card */
export function SummaryRow({ icon: Icon, label, value }) {
  return (
    <div className="act-od-srow">
      <Icon size={18} className="act-od-srow__icon" aria-hidden="true" />
      <span className="act-od-srow__label">{label}</span>
      <span className="act-od-srow__value">{value}</span>
    </div>
  );
}

/** Label / amount row inside the payment card, with an optional struck-through old price */
export function MoneyRow({ label, value, bold, muted, slashFrom }) {
  return (
    <div className="act-od-money">
      <span className={`act-od-money__label ${muted ? "is-muted" : ""}`}>{label}</span>
      <span className="act-od-money__amount">
        <span className={`act-od-money__value ${bold ? "is-bold" : ""}`}>{value}</span>
        {Number(slashFrom) > 0 ? (
          <span className="act-od-money__slash">{formatNaira(Number(slashFrom))}</span>
        ) : null}
      </span>
    </div>
  );
}

// ============================================================================
// CARDS
// ============================================================================

/**
 * The summary card at the top: reference, total, date, status banner and tip
 * @param {Object} props
 * @param {string} props.referenceLabel - e.g. "Order Reference"
 * @param {string} props.reference
 * @param {number} props.total
 * @param {string|null} props.createdAt
 * @param {{ bg: string, dot: string, text: string, label: string }} props.theme
 * @param {string} props.tip
 * @returns {JSX.Element}
 */
export function DetailHero({ referenceLabel, reference, total, createdAt, theme, tip }) {
  return (
    <div className="act-od-card act-od-hero">
      <div className="act-od-hero__top">
        <div>
          <p className="act-od-hero__caption">{referenceLabel}</p>
          <p className="act-od-hero__value act-od-hero__value--ref">#{reference}</p>
        </div>
        <div className="act-od-hero__end">
          <p className="act-od-hero__caption">Total</p>
          <p className="act-od-hero__value">{formatNaira(total)}</p>
        </div>
      </div>
      <p className="act-od-hero__date">
        <IoCalendarOutline size={14} aria-hidden="true" />
        {formatOrderDateTime(createdAt)}
      </p>
      <div className="act-od-hero__status" style={{ backgroundColor: theme.bg, color: theme.text }}>
        <IoCubeOutline size={16} style={{ color: theme.dot }} aria-hidden="true" />
        {theme.label}
      </div>
      <p className="act-od-tip">
        <IoInformationCircleOutline size={16} aria-hidden="true" />
        <span>{tip}</span>
      </p>
    </div>
  );
}

/**
 * "Escrow summary" card: status pill, amount and caption, then any banner / action buttons
 * @param {Object} props
 * @param {{ theme: object, amountLabel: string, amountText: string } | null} [props.escrow] - From the order detail model (null before payment)
 * @param {React.ReactNode} [props.children] - Cancelled banner and action buttons
 * @returns {JSX.Element}
 */
export function EscrowCard({ escrow = null, children = null }) {
  return (
    <div className="act-od-card">
      {escrow ? (
        <>
          <p className="act-od-label">Escrow summary</p>
          <div className="act-od-escrow__row">
            <span className="act-od-escrow__label">Escrow status</span>
            <StatusPill theme={escrow.theme} />
          </div>
          <div className="act-od-escrow__row act-od-escrow__row--amount">
            <span className="act-od-escrow__muted">{escrow.amountLabel}</span>
            <span className="act-od-escrow__amount">{escrow.amountText}</span>
          </div>
          <p className="act-od-escrow__caption">{escrow.theme.caption}</p>
        </>
      ) : (
        <p className="act-od-label">Order summary</p>
      )}
      {children}
    </div>
  );
}

/**
 * Red "cancelled" banner used in the escrow / return summary cards
 * @param {Object} props
 * @param {string} props.message
 * @returns {JSX.Element}
 */
export function CancelledBanner({ message }) {
  return (
    <div className="act-od-cancelled">
      <IoCloseCircleOutline size={20} aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}

/**
 * Side-by-side action buttons under a summary card, with an optional explanation line
 * @param {Object} props
 * @param {{ key: string, label: string, tone: "cancel"|"raise"|"secondary", onClick: () => void }[]} props.actions
 * @param {string} [props.notice] - Explanation shown below the buttons
 * @returns {JSX.Element}
 */
export function SummaryActions({ actions, notice = "" }) {
  return (
    <>
      <div className="act-od-actions">
        {actions.map(({ key, label, tone, onClick }) => (
          <button key={key} type="button" className={`act-od-abtn act-od-abtn--${tone}`} onClick={onClick}>
            {label}
          </button>
        ))}
      </div>
      {notice ? (
        <div className="act-od-notice" role="status">
          <IoInformationCircleOutline size={18} aria-hidden="true" />
          <p>{notice}</p>
        </div>
      ) : null}
    </>
  );
}

/**
 * Card with a pin, a title and address text, followed by icon rows
 * @param {Object} props
 * @param {string} props.title - e.g. "Delivery Address"
 * @param {string} props.text
 * @param {{ icon: Function, label: string, value: string }[]} props.rows
 * @returns {JSX.Element}
 */
export function PlaceCard({ title, text, rows }) {
  return (
    <div className="act-od-card act-od-card--bordered">
      <div className="act-od-place">
        <span className="act-od-place__icon">
          <IoLocation size={18} aria-hidden="true" />
        </span>
        <div>
          <p className="act-od-place__title">{title}</p>
          <p className="act-od-place__text">{text}</p>
        </div>
      </div>
      <div className="act-od-meta">
        {rows.map(({ icon, label, value }) => (
          <SummaryRow key={label} icon={icon} label={label} value={value} />
        ))}
      </div>
    </div>
  );
}

/**
 * Item rows: thumbnail, name, quantity chip and price
 * @param {Object} props
 * @param {{ id: string, name: string, thumb: string, qty: number, price: number }[]} props.lines
 * @returns {JSX.Element}
 */
export function ItemsCard({ lines }) {
  return (
    <div className="act-od-card">
      {lines.map((line) => (
        <div key={line.id} className="act-od-item">
          <span className="act-od-item__thumb">
            <Image src={line.thumb} alt="" width={56} height={56} unoptimized />
          </span>
          <p className="act-od-item__name">{line.name}</p>
          <div className="act-od-item__right">
            <span className="act-od-qty">
              <span className="act-od-qty__label">Quantity</span>
              <span className="act-od-qty__value">{line.qty}</span>
            </span>
            <span className="act-od-item__price">{formatNaira(line.price)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The shop card: avatar, name and location. Buttons go in `children`.
 * @param {Object} props
 * @param {{ name: string, meta: string, phone?: string }} props.shop
 * @param {string} [props.subtitle] - Small line under "Shop"
 * @param {React.ReactNode} [props.children]
 * @returns {JSX.Element}
 */
export function ShopCard({ shop, subtitle, children }) {
  return (
    <div className="act-od-card act-od-card--bordered">
      <div className="act-od-place">
        <span className="act-od-place__icon">
          <IoStorefrontOutline size={18} aria-hidden="true" />
        </span>
        <div className="act-od-place__head">
          <p className="act-od-place__title">Shop</p>
          {subtitle ? <p className="act-od-place__sub">{subtitle}</p> : null}
        </div>
      </div>
      <div className="act-od-shop">
        <span className="act-od-shop__avatar">{initialsOf(shop.name)}</span>
        <div className="act-od-shop__identity">
          <p className="act-od-shop__name">{shop.name.toUpperCase()}</p>
          <p className="act-od-shop__meta">{shop.meta}</p>
          {shop.phone ? <p className="act-od-shop__phone">{shop.phone}</p> : null}
        </div>
      </div>
      {children}
    </div>
  );
}
