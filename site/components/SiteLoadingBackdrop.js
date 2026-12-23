"use client";

/**
 * Full-page loading overlay. Dimmed backdrop, centered card, spinner, and text.
 * Blocks pointer interaction while a page or blocking request is in progress.
 */
export default function SiteLoadingBackdrop({ text = "Loading..." }) {
  return (
    <div
      className="entrepreneur-loading-backdrop"
      role="status"
      aria-live="polite"
      aria-label={text}
    >
      <div className="entrepreneur-loading-backdrop__card">
        <span
          className="site-process-loader__spinner site-process-loader__spinner--brand"
          aria-hidden="true"
        />
        <p className="entrepreneur-loading-backdrop__text">{text}</p>
      </div>
    </div>
  );
}
