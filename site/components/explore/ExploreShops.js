"use client";

/**
 * Explore shop lists
 *
 * One screen for the app's `State-shops` (all shops in a state, with its
 * town filter), "Recently viewed shops" and `Area-shops` (shops in the map's
 * current area) routes:
 *
 * - `/explore/shops?state=Lagos`
 * - `/explore/shops?recent=1`
 * - `/explore/shops?area=1` (ids handed over from the map)
 *
 * @module components/explore/ExploreShops
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { IoArrowBack, IoLocationOutline, IoStorefrontOutline } from "react-icons/io5";
import { readAreaShopIds, vendorCityRaw, vendorStateName } from "../../lib/explore";
import { useExplore } from "./ExploreContext";
import { KindFilter, ShopCard } from "./ExploreParts";

/** @param {unknown} value */
const townKey = (value) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export default function ExploreShops() {
  const params = useSearchParams();
  const stateParam = params.get("state") || "";
  const recent = params.get("recent") === "1";
  const area = params.get("area") === "1";
  const { vendors, kindVendors, kindRecentShops, loading, error, kind, setKind, reload } = useExplore();
  const [town, setTown] = useState("");
  const [areaIds, setAreaIds] = useState(null);

  useEffect(() => {
    if (area) setAreaIds(new Set(readAreaShopIds()));
  }, [area]);

  useEffect(() => {
    setTown("");
  }, [stateParam, recent, area]);

  const title = recent
    ? "Recently viewed shops"
    : area
      ? "Shops in this area"
      : stateParam
        ? `Shops in ${stateParam}`
        : "Shops";

  /** Shops for this screen before the town filter */
  const scoped = useMemo(() => {
    if (recent) return kindRecentShops;
    if (area) {
      if (!areaIds) return [];
      // area ids were chosen on the map for the kind then selected; keep the kind filter on
      return kindVendors.filter((shop) => areaIds.has(String(shop.id)));
    }
    if (stateParam) {
      return kindVendors.filter((shop) => {
        const state = vendorStateName(shop) || "Other";
        return state === stateParam;
      });
    }
    return kindVendors;
  }, [recent, area, areaIds, stateParam, kindRecentShops, kindVendors]);

  /** Town rows (state screens only), biggest first */
  const towns = useMemo(() => {
    if (!stateParam) return [];
    const counts = new Map();
    let other = 0;
    for (const shop of scoped) {
      const city = vendorCityRaw(shop);
      const key = townKey(city);
      if (!key) {
        other += 1;
        continue;
      }
      const row = counts.get(key) || { key, name: city, count: 0 };
      row.count += 1;
      counts.set(key, row);
    }
    const rows = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    if (other > 0) rows.push({ key: "__other__", name: "Other", count: other });
    return rows;
  }, [scoped, stateParam]);

  const shown = useMemo(() => {
    if (!town) return scoped;
    if (town === "__other__") return scoped.filter((shop) => !townKey(vendorCityRaw(shop)));
    return scoped.filter((shop) => townKey(vendorCityRaw(shop)) === town);
  }, [scoped, town]);

  const hiddenByKind = !recent && !area && !stateParam ? 0 : vendors.length - kindVendors.length;

  return (
    <div className="ex-stack">
      <div className="ex-head">
        <Link href="/explore" className="ex-back">
          <IoArrowBack size={16} /> Explore
        </Link>
        <h1 className="ex-title">{title}</h1>
        {!loading && !error ? (
          <p className="ex-muted">
            {shown.length} {shown.length === 1 ? "shop" : "shops"}
            {town && town !== "__other__" ? ` in ${towns.find((row) => row.key === town)?.name ?? ""}` : ""}
          </p>
        ) : null}
      </div>

      <KindFilter kind={kind} onChange={setKind} />

      {towns.length > 1 ? (
        <div className="ex-chips" role="group" aria-label="Filter by town">
          <button
            type="button"
            className={`ex-chip${!town ? " is-selected" : ""}`}
            aria-pressed={!town}
            onClick={() => setTown("")}
          >
            <IoLocationOutline size={14} /> All ({scoped.length})
          </button>
          {towns.map((row) => (
            <button
              key={row.key}
              type="button"
              className={`ex-chip${town === row.key ? " is-selected" : ""}`}
              aria-pressed={town === row.key}
              onClick={() => setTown(town === row.key ? "" : row.key)}
            >
              {row.name} ({row.count})
            </button>
          ))}
        </div>
      ) : null}

      {loading ? (
        <div className="ex-center" role="status">
          <div className="ex-spinner" aria-label="Loading shops" />
        </div>
      ) : error ? (
        <div className="ex-center" role="alert">
          <p className="ex-muted">{error}</p>
          <button type="button" className="ex-btn" onClick={() => void reload()}>Try again</button>
        </div>
      ) : shown.length === 0 ? (
        <div className="ex-center">
          <div className="ex-empty">
            <div className="ex-empty__icon"><IoStorefrontOutline size={28} /></div>
            <h2 className="ex-empty__title">No shops here</h2>
            <p className="ex-muted">
              {area && !areaIds?.size
                ? "Open the map and pick an area to see its shops."
                : hiddenByKind > 0 && kind !== "all"
                  ? "No shops match this filter. Try All shops."
                  : "No shops to show yet."}
            </p>
            <Link href="/explore" className="ex-btn">Back to Explore</Link>
          </div>
        </div>
      ) : (
        <div className="ex-grid">
          {shown.map((shop) => (
            <ShopCard key={`list-${shop.id}`} shop={shop} />
          ))}
        </div>
      )}
    </div>
  );
}
