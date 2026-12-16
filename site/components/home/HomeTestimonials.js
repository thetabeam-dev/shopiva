"use client";

/**
 * Home Testimonials Component
 *
 * Horizontally scrolling carousel of real buyer reviews with previous/next
 * controls. Renders nothing when there are no reviews to show.
 *
 * Uses namespaced `home-*` classes and <div>/<button> elements because the
 * shared entrepreneur layout styles bare `main section`, `h2`, etc.
 *
 * @module components/home/HomeTestimonials
 */

import React, { useRef } from "react";

// ============================================================================
// CONSTANTS
// ============================================================================

const TITLE = "Loved by DeeDyte shoppers";
const CARD_TONES = ["is-grey", "is-warm", "is-grey"];
const STAR_COUNT = 5;

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * Inline arrow icon so the glyph is geometrically centered in its button.
 * @param {{ direction: "left" | "right" }} props
 */
function ArrowIcon({ direction }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", transform: direction === "left" ? "scaleX(-1)" : undefined }}
    >
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * @param {Object} props
 * @param {Array<{ id: string, rating: number, comment: string, name: string, location: string }>} props.reviews
 * @returns {JSX.Element | null}
 */
export default function HomeTestimonials({ reviews = [] }) {
  const trackRef = useRef(null);

  if (!reviews.length) return null;

  const average = reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;

  // ============================================================================
  // HANDLERS
  // ============================================================================

  /**
   * Scrolls the track by roughly one card
   * @param {1 | -1} direction
   */
  const scrollByCard = (direction) => {
    const track = trackRef.current;
    if (!track) return;
    const card = track.querySelector(".home-testimonial-card");
    const step = card ? card.getBoundingClientRect().width + 16 : track.clientWidth * 0.8;
    track.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  // ============================================================================
  // RENDER HELPERS
  // ============================================================================

  /**
   * Renders the star row for the heading
   */
  const renderStars = () => (
    <div className="home-testimonial-stars" aria-label={`Average rating ${average.toFixed(1)} out of 5`}>
      {Array.from({ length: STAR_COUNT }, (_, index) => (
        <span key={index} className={index < Math.round(average) ? "is-filled" : ""} aria-hidden="true">
          {index < Math.round(average) ? "\u2605" : "\u2606"}
        </span>
      ))}
    </div>
  );

  /**
   * Renders one review card
   * @param {{ id: string, rating: number, comment: string, name: string, location: string }} review
   * @param {number} index
   */
  const renderReview = (review, index) => (
    <div key={review.id} className={`home-testimonial-card ${CARD_TONES[index % CARD_TONES.length]}`}>
      <span className="home-testimonial-rating">&#9733; {review.rating.toFixed(1)}</span>
      <span className="home-testimonial-quote" aria-hidden="true">
        &ldquo;
      </span>
      <p className="home-testimonial-text">{review.comment}</p>
      <div className="home-testimonial-author">
        <span className="home-testimonial-avatar" aria-hidden="true">
          {review.name.charAt(0).toUpperCase()}
        </span>
        <div className="home-testimonial-meta">
          <b>{review.name}</b>
          {review.location ? <span>{review.location}</span> : null}
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <div className="home-testimonials">
      <div className="home-testimonials-inner">
        {renderStars()}
        <h2 className="home-testimonials-title">{TITLE}</h2>

        <div className="home-testimonial-track" ref={trackRef}>
          {reviews.map(renderReview)}
        </div>

        <div className="home-testimonial-controls">
          <button
            type="button"
            className="home-testimonial-arrow"
            aria-label="Previous reviews"
            onClick={() => scrollByCard(-1)}
          >
            <ArrowIcon direction="left" />
          </button>
          <button
            type="button"
            className="home-testimonial-arrow is-primary"
            aria-label="Next reviews"
            onClick={() => scrollByCard(1)}
          >
            <ArrowIcon direction="right" />
          </button>
        </div>
      </div>
    </div>
  );
}
