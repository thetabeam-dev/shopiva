"use client";

/**
 * Explore (browse)
 *
 * Web version of the app's `ExploreBrowse`: a "Start your search" pill that
 * opens the map, then "Recently viewed shops" (signed-in buyers) and one
 * "Shops in {state}" row per state, each with a see-all arrow.
 *
 * @module components/explore/ExploreBrowse
 */

import { useMemo } from "react";
import Link from "next/link";
import {
  IoArrowForward,
  IoLocationOutline,
  IoMapOutline,
  IoRefresh,
  IoSearchOutline,
  IoStorefrontOutline,
} from "react-icons/io5";
import { commerceKindLabel } from "../../lib/commerceKind";
import { groupShopsByState } from "../../lib/explore";
import { useExplore } from "./ExploreContext";
import { KindFilter, ShopRow } from "./ExploreParts";

export default function ExploreBrowse() {
  const { kindVendors, kindRecentShops, loading, refreshing, error, kind, setKind, reload } = useExplore();
  const sections = useMemo(() => groupShopsByState(kindVendors), [kindVendors]);
  const empty = !loading && !error && sections.length === 0 && kindRecentShops.length === 0;

  return (
    <div className="ex-stack">
      <div className="ex-hero">
        <div className="ex-hero__copy">
          <h1 className="ex-title">Explore</h1>
          <p className="ex-muted">Find trusted shops near you, or browse by state.</p>
        </div>
        <div className="ex-hero__tools">
          <Link href="/explore/map" className="ex-tool ex-map-entry">
            <IoMapOutline size={16} /> Map view
          </Link>
          <button type="button" className="ex-tool" onClick={() => void reload()} disabled={refreshing || loading}>
            <IoRefresh size={16} /> {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      <Link href="/explore/map" className="ex-search ex-search--pill ex-map-entry" aria-label="Search places on map">
        <IoLocationOutline size={18} color="#8a8a8a" />
        <span className="ex-search__placeholder">Start your search</span>
        <IoSearchOutline size={20} color="#8a8a8a" />
      </Link>

      <KindFilter kind={kind} onChange={setKind} />

      {loading ? (
        <div className="ex-center" role="status">
          <div className="ex-spinner" aria-label="Loading shops" />
        </div>
      ) : error ? (
        <div className="ex-center" role="alert">
          <p className="ex-muted">{error}</p>
          <button type="button" className="ex-btn" onClick={() => void reload()}>Try again</button>
        </div>
      ) : empty ? (
        <div className="ex-center">
          <div className="ex-empty">
            <div className="ex-empty__icon"><IoStorefrontOutline size={28} /></div>
            <h2 className="ex-empty__title">{commerceKindLabel(kind)}</h2>
            <p className="ex-muted">
              {kind === "edible"
                ? "No Edible Shops Are Available Yet."
                : kind === "non_edible"
                  ? "No Non-edible Shops Are Available Yet."
                  : "No Shops Are Available Yet."}
            </p>
          </div>
        </div>
      ) : (
        <>
          {kindRecentShops.length ? (
            <div className="ex-section">
              <Link
                href="/explore/shops?recent=1"
                className="ex-section__head"
                aria-label="See all recently viewed shops"
              >
                <h2 className="ex-section__title">Recently viewed shops</h2>
                <IoArrowForward size={20} />
              </Link>
              <ShopRow shops={kindRecentShops} keyPrefix="recent" />
            </div>
          ) : null}

          {sections.map((section) => (
            <div className="ex-section" key={section.state}>
              <Link
                href={`/explore/shops?state=${encodeURIComponent(section.state)}`}
                className="ex-section__head"
                aria-label={`See all shops in ${section.state}`}
              >
                <h2 className="ex-section__title">Shops in {section.state}</h2>
                <IoArrowForward size={20} />
              </Link>
              <ShopRow shops={section.shops} keyPrefix={section.state} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}
