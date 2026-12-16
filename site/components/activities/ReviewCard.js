"use client";

/**
 * Review Card Component
 *
 * One purchased item waiting for a product review, laid out like the mobile app's
 * "pending reviews" row: product image, order id, "product • Qty n", the
 * "Rate this product" call to action and the shop name. Opens the write-review panel.
 *
 * @module components/activities/ReviewCard
 */

import "./assets/review.css";
import Image from "next/image";

/**
 * @param {Object} props
 * @param {object} props.item - Card model from `useBuyerPendingReviews`
 * @param {boolean} [props.selected] - Its review panel is open
 * @param {(item: object) => void} props.onOpen
 * @returns {JSX.Element}
 */
export default function ReviewCard({ item, selected = false, onOpen }) {
  return (
    <button
      type="button"
      className={`act-rv-card${selected ? " is-selected" : ""}`}
      id={`review-${item.id}`}
      onClick={() => onOpen(item)}
    >
      <span className="act-rv-card__top">
        <Image className="act-rv-card__image" src={item.thumb} alt="" width={44} height={44} unoptimized />
        <span className="act-rv-card__body">
          <span className="act-rv-card__order">ORD-{item.orderId}</span>
          <span className="act-rv-card__meta">
            {item.productName} • {item.quantity ? `Qty ${item.quantity}` : "1 item"}
          </span>
        </span>
        <span className="act-rv-card__action">Rate this product</span>
      </span>
      <span className="act-rv-card__shop">{item.shopName || "Shop"}</span>
    </button>
  );
}
