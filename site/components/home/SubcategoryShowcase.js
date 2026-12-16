/**
 * Subcategory Showcase Component
 *
 * Homepage grid of category cards. Each card shows up to four sub-categories
 * as image tiles (one representative product each) with a label underneath.
 *
 * Uses namespaced `home-*` classes and <div> wrappers because the shared
 * entrepreneur layout styles bare `main section`, `h2`, etc.
 *
 * @module components/home/SubcategoryShowcase
 */

import React from "react";
import Link from "next/link";
import Image from "next/image";

// ============================================================================
// CONSTANTS
// ============================================================================

const SECTION_TITLE = "Shop by sub-category";
const SECTION_SUBTITLE = "Fresh finds from vendors across DeeDyte, grouped the way you shop.";

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {Array<{ key: string, title: string, path: string, tiles: Array<{ id: number, label: string, image: string, isVideo?: boolean, productName: string, path: string }> }>} props.cards
 * @returns {JSX.Element | null} The showcase, or null when there is nothing to show
 */
export default function SubcategoryShowcase({ cards = [] }) {
  if (!cards.length) return null;

  // ============================================================================
  // RENDER HELPERS
  // ============================================================================

  /**
   * Renders a single sub-category tile
   * @param {{ id: number, label: string, image: string, isVideo?: boolean, productName: string, path: string }} tile
   */
  const renderTile = (tile) => (
    <Link key={tile.id} href={tile.path} className="home-tile" title={tile.productName}>
      <span className="home-tile-media">
        {tile.isVideo ? (
          // Video-only products have no still image: show the first frame
          <video src={`${tile.image}#t=0.1`} muted playsInline preload="metadata" aria-label={`${tile.label}: ${tile.productName}`} />
        ) : (
          <Image
            src={tile.image}
            alt={`${tile.label}: ${tile.productName}`}
            loading="lazy"
            decoding="async"
            unoptimized
            width={400}
            height={400}
          />
        )}
      </span>
      <span className="home-tile-label">{tile.label}</span>
    </Link>
  );

  /**
   * Renders a category card with its tiles
   * @param {{ key: string, title: string, path: string, tiles: Array }} card
   */
  const renderCard = (card) => (
    <div key={card.key} className="home-showcase-card">
      <Link href={card.path} className="home-showcase-card-head">
        <span className="home-showcase-card-title">{card.title}</span>
        <span className="home-showcase-card-chevron" aria-hidden="true">
          &#8250;
        </span>
      </Link>
      <div className="home-tile-grid">{card.tiles.map(renderTile)}</div>
    </div>
  );

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <div className="home-showcase" id="home-showcase">
      <div className="home-showcase-inner">
        <div className="home-showcase-head">
          <h2 className="home-showcase-title">{SECTION_TITLE}</h2>
          <p className="home-showcase-subtitle">{SECTION_SUBTITLE}</p>
        </div>
        <div className="home-showcase-grid">{cards.map(renderCard)}</div>
      </div>
    </div>
  );
}
