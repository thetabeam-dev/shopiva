"use client";

/**
 * Reviews List Component
 *
 * Purchased items waiting for a product review, as in the mobile app's pending reviews
 * screen: a list of "Rate this product" cards (or "No pending reviews"). A card opens the
 * write-review panel.
 *
 * @module components/activities/ReviewsList
 */

import { useState } from "react";
import { useBuyerPendingReviews } from "../../lib/buyerActivities";
import { DETAIL_KINDS, useActivityDetail } from "./ActivityDetailContext";
import ReviewCard from "./ReviewCard";
import SiteLoadingBackdrop from "../SiteLoadingBackdrop";
import "./assets/review.css";

/** @returns {JSX.Element} */
export default function ReviewsList() {
  const { loading, error, items, removeItem } = useBuyerPendingReviews();
  const { selected, openDetail } = useActivityDetail();
  const [notice, setNotice] = useState("");

  /** Opens the write-review panel; after a post the item leaves the list */
  const open = (item) => {
    setNotice("");
    openDetail(DETAIL_KINDS.review, item.id, {
      item,
      onDone: (message) => {
        removeItem(item.id);
        setNotice(message);
      },
    });
  };

  if (loading) return <SiteLoadingBackdrop text="Loading reviews..." />;
  if (error) {
    return (
      <p className="act-rv-state act-rv-state--error" role="alert">
        {error}
      </p>
    );
  }

  return (
    <>
      {notice ? (
        <p className="act-rv-notice" role="status">
          {notice}
        </p>
      ) : null}

      {items.length === 0 ? (
        <div className="act-rv-empty">
          <h2 className="act-rv-empty__title">No pending reviews</h2>
          <p className="act-rv-empty__text">
            Orders you have received will show up here once they are marked delivered.
          </p>
        </div>
      ) : (
        <div className="act-grid">
          {items.map((item) => (
            <ReviewCard
              key={item.id}
              item={item}
              selected={selected?.kind === DETAIL_KINDS.review && selected.id === item.id}
              onOpen={open}
            />
          ))}
        </div>
      )}
    </>
  );
}
