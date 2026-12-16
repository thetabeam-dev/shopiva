"use client";

/**
 * Review Write Panel Component
 *
 * The mobile app's "Write a review" screen in the detail panel: product card, star rating
 * with its label, "How was your experience?" tags (Poor / Average / Good / Best), the
 * optional written review (500 characters) and Submit Review / Cancel at the bottom.
 * A rating and an experience tag are required, as in the app.
 *
 * @module components/activities/ReviewWritePanel
 */

import { useState } from "react";
import {
  IoCubeOutline,
  IoHeartOutline,
  IoRemoveOutline,
  IoSadOutline,
  IoStar,
  IoStarOutline,
  IoThumbsUpOutline,
} from "react-icons/io5";
import { submitProductReview } from "../../lib/buyerActivities";
import DetailSheet from "./DetailSheet";
import "./assets/review.css";
import Image from "next/image";

// ============================================================================
// CONSTANTS
// ============================================================================

const COMMENT_MAX = 500;
const STAR_VALUES = [1, 2, 3, 4, 5];

/** Label under the stars (same wording as the app) */
const RATING_LABELS = {
  0: "Tap a star to rate",
  1: "Terrible",
  2: "Poor",
  3: "Okay",
  4: "Good",
  5: "Excellent",
};

/** Experience tags (same ids, labels and colours as the app) */
const REVIEW_OPTIONS = [
  { id: "poor", label: "Poor", Icon: IoSadOutline, color: "#DC2626" },
  { id: "average", label: "Average", Icon: IoRemoveOutline, color: "#D97706" },
  { id: "good", label: "Good", Icon: IoThumbsUpOutline, color: "#16A34A" },
  { id: "best", label: "Best", Icon: IoHeartOutline, color: "#2563EB" },
];

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {string} props.id - Order item id
 * @param {{ item: object, onDone: (message: string) => void } | null} props.data - From the list
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
export default function ReviewWritePanel({ data, onClose }) {
  const item = data?.item || null;

  const [rating, setRating] = useState(0);
  const [reviewType, setReviewType] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async () => {
    if (submitting || !item) return;
    if (rating === 0) {
      setError("Rating required. Please provide a rating by selecting stars.");
      return;
    }
    if (!reviewType) {
      setError("Review type required. Please select how your experience was.");
      return;
    }
    setError("");
    setSubmitting(true);
    const result = await submitProductReview(item, { rating, reviewTag: reviewType, comment });
    if (!result.ok) {
      setError(result.message);
      setSubmitting(false);
      return;
    }
    data.onDone?.(result.message);
    onClose();
  };

  return (
    <DetailSheet
      title="Product review"
      loading={false}
      failed={!item}
      failedMessage="Pick a product from the list to review it."
      onClose={() => !submitting && onClose()}
      footer={
        item ? (
          <div className="act-rv-footer">
            <button
              type="button"
              className={`act-rv-submit${rating === 0 || !reviewType || submitting ? " is-dim" : ""}`}
              onClick={handleSubmit}
              disabled={submitting}
            >
              {submitting ? "Submitting review…" : "Submit Review"}
            </button>
            <button type="button" className="act-rv-cancel" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
          </div>
        ) : null
      }
    >
      {item ? (
        <>
          <div className="act-rv-product">
            {item.thumb ? (
              <Image className="act-rv-product__image" src={item.thumb} alt="" width={72} height={72} unoptimized />
            ) : (
              <span className="act-rv-product__image act-rv-product__image--empty">
                <IoCubeOutline size={28} aria-hidden="true" />
              </span>
            )}
            <div className="act-rv-product__meta">
              <p className="act-rv-product__eyebrow">Write a review</p>
              <p className="act-rv-product__name">{item.productName}</p>
              {item.shopName ? <p className="act-rv-product__shop">From {item.shopName}</p> : null}
            </div>
          </div>

          <div className="act-rv-box">
            <p className="act-rv-box__title">How would you rate this product?</p>
            <div className="act-rv-stars" role="radiogroup" aria-label="Rating">
              {STAR_VALUES.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={rating === value}
                  aria-label={`Rate ${value} out of 5 stars`}
                  className={`act-rv-star${value <= rating ? " is-on" : ""}`}
                  onClick={() => setRating(value)}
                  disabled={submitting}
                >
                  {value <= rating ? <IoStar size={40} /> : <IoStarOutline size={40} />}
                </button>
              ))}
            </div>
            <p className={`act-rv-stars__label${rating > 0 ? " is-on" : ""}`}>{RATING_LABELS[rating]}</p>
          </div>

          <div className="act-rv-box">
            <p className="act-rv-box__title">How was your experience?</p>
            <div className="act-rv-tags">
              {REVIEW_OPTIONS.map(({ id, label, Icon, color }) => {
                const on = reviewType === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`act-rv-tag${on ? " is-on" : ""}`}
                    style={on ? { backgroundColor: color, borderColor: color } : undefined}
                    aria-pressed={on}
                    onClick={() => setReviewType(id)}
                    disabled={submitting}
                  >
                    <Icon size={18} color={on ? "#FFFFFF" : color} aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="act-rv-box">
            <p className="act-rv-box__title">Your review</p>
            <p className="act-rv-box__hint">Optional — help other shoppers</p>
            <textarea
              className="act-rv-input"
              value={comment}
              maxLength={COMMENT_MAX}
              onChange={(event) => setComment(event.target.value)}
              placeholder="What did you like or dislike? Quality, delivery, packaging…"
              aria-label="Your review"
              disabled={submitting}
            />
            <p className="act-rv-count">
              {comment.length}/{COMMENT_MAX}
            </p>
          </div>

          {error ? (
            <p className="act-rv-error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      ) : null}
    </DetailSheet>
  );
}
