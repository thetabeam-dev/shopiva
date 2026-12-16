"use client";

/**
 * Home FAQ Component
 *
 * Accordion of common questions. One item is open at a time; the first is
 * open by default. Also emits FAQPage structured data for search engines.
 *
 * Uses namespaced `home-*` classes and <div>/<button> elements because the
 * shared entrepreneur layout styles bare `main section`, `h2`, etc.
 *
 * @module components/home/HomeFaq
 */

import React, { useEffect, useState } from "react";
import { FAQ_ITEMS } from "./faqData";

// ============================================================================
// CONSTANTS
// ============================================================================

const FAQ_TITLE = "Frequently Asked Questions";
const FAQ_SUBTITLE = "Quick answers about orders, payments, delivery, disputes, and selling.";


// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @returns {JSX.Element} The FAQ section
 */
export default function HomeFaq() {
  const [openIndex, setOpenIndex] = useState(0);

  // Arriving from another page via `/#faqs` (e.g. the Activities sidebar): scroll to this
  // section once the page has laid out, since the images above shift the position
  useEffect(() => {
    if (window.location.hash !== "#faqs") return undefined;
    const timers = [0, 400, 1200].map((delay) =>
      setTimeout(() => document.getElementById("faqs")?.scrollIntoView({ block: "start" }), delay),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_ITEMS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };

  // ============================================================================
  // RENDER HELPERS
  // ============================================================================

  /**
   * Renders one accordion item
   * @param {{ question: string, answer: string }} item
   * @param {number} index
   */
  const renderItem = (item, index) => {
    const isOpen = openIndex === index;
    const panelId = `home-faq-panel-${index}`;

    return (
      <div key={item.question} className={`home-faq-item${isOpen ? " is-open" : ""}`}>
        <button
          type="button"
          className="home-faq-question"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={() => setOpenIndex(isOpen ? -1 : index)}
        >
          <span>
            {index + 1}. {item.question}
          </span>
          <span className="home-faq-icon" aria-hidden="true">
            {isOpen ? "\u2212" : "+"}
          </span>
        </button>
        {isOpen && (
          <div id={panelId} role="region" className="home-faq-answer">
            {item.answer}
          </div>
        )}
      </div>
    );
  };

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <div className="home-faq" id="faqs">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <div className="home-faq-inner">
        <h2 className="home-faq-title">{FAQ_TITLE}</h2>
        <p className="home-faq-subtitle">{FAQ_SUBTITLE}</p>
        <div className="home-faq-list">{FAQ_ITEMS.map(renderItem)}</div>
      </div>
    </div>
  );
}
