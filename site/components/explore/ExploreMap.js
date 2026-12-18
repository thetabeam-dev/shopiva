"use client";

/**
 * Explore map
 *
 * Web version of the app's `ExploreMap`: place search with suggestions,
 * category chips, a map with shop pins, locate / zoom controls and a
 * "Shops in this area" list (the app's bottom sheet) that follows the map.
 * Selecting a place ranks shops within 25 km (or the 8 nearest); otherwise the
 * list shows the shops inside the visible map region.
 *
 * @module components/explore/ExploreMap
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  IoAdd,
  IoArrowForward,
  IoClose,
  IoGridOutline,
  IoLocate,
  IoLocationOutline,
  IoRemove,
  IoStorefrontOutline,
} from "react-icons/io5";
import { matchesCommerceKind, shopCategoryList } from "../../lib/commerceKind";
import {
  distanceKm,
  formatCategory,
  storeAreaShopIds,
  vendorCoordinate,
} from "../../lib/explore";
import { useExplore } from "./ExploreContext";
import { KindFilter, PlaceSearch, ShopCard } from "./ExploreParts";

const ExploreMapSurface = dynamic(() => import("./ExploreMapSurface"), {
  ssr: false,
  loading: () => <div className="ex-map__loading">Loading map…</div>,
});

const LAPTOP_MAP_QUERY = "(min-width: 900px)";

export default function ExploreMap() {
  const router = useRouter();
  const [laptopScreen, setLaptopScreen] = useState(false);
  const { kindVendors, loading, error, kind, setKind, reload } = useExplore();

  useEffect(() => {
    const media = window.matchMedia(LAPTOP_MAP_QUERY);
    const sync = () => {
      if (media.matches) {
        setLaptopScreen(true);
        return;
      }
      setLaptopScreen(false);
      router.replace("/explore");
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [router]);
  const [query, setQuery] = useState("");
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [showMe, setShowMe] = useState(false);
  const [region, setRegion] = useState(null);
  const [category, setCategory] = useState(null);
  const [focus, setFocus] = useState(null);
  const [map, setMap] = useState(null);
  const [locating, setLocating] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");

  useEffect(() => {
    setCategory(null);
  }, [kind]);

  const categoryOptions = useMemo(() => {
    const counts = new Map();
    for (const shop of kindVendors) {
      for (const cat of shopCategoryList(shop)) {
        if (!matchesCommerceKind(cat, kind)) continue;
        const key = cat.toLowerCase();
        const prev = counts.get(key) || { key, label: formatCategory(cat), count: 0 };
        prev.count += 1;
        counts.set(key, prev);
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [kindVendors, kind]);

  /** Shops that have map coordinates (and the chosen category) */
  const mapShops = useMemo(
    () =>
      kindVendors
        .map((shop) => ({ shop, coordinate: vendorCoordinate(shop) }))
        .filter((pin) => pin.coordinate)
        .filter(({ shop }) => !category || shopCategoryList(shop).some((cat) => cat.toLowerCase() === category)),
    [kindVendors, category],
  );

  const visibleShops = useMemo(() => {
    if (selectedPlace) {
      const ranked = mapShops
        .map((pin) => ({ ...pin, distanceKm: distanceKm(selectedPlace, pin.coordinate) }))
        .sort((a, b) => a.distanceKm - b.distanceKm);
      const nearby = ranked.filter((pin) => pin.distanceKm <= 25);
      return nearby.length ? nearby : ranked.slice(0, 8);
    }
    if (!region) return mapShops;
    return mapShops.filter(
      ({ coordinate }) =>
        Math.abs(coordinate.lat - region.lat) <= region.latHalf &&
        Math.abs(coordinate.lng - region.lng) <= region.lngHalf,
    );
  }, [mapShops, region, selectedPlace]);

  const flyTo = useCallback((lat, lng, zoom = 12) => {
    setFocus({ lat, lng, zoom, tick: Date.now() });
  }, []);

  const pickPlace = (place) => {
    setQuery(place.label);
    setSelectedPlace({ lat: place.lat, lng: place.lng });
    flyTo(place.lat, place.lng, 12);
  };

  const clearSearch = () => {
    setQuery("");
    setSelectedPlace(null);
  };

  const goToMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPickerOpen(true);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const spot = { lat: position.coords.latitude, lng: position.coords.longitude };
        setShowMe(true);
        setQuery("Current location");
        setSelectedPlace(spot);
        flyTo(spot.lat, spot.lng, 12);
      },
      () => {
        setLocating(false);
        setPickerOpen(true);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const pickFromModal = (place) => {
    setPickerOpen(false);
    setPickerQuery("");
    setShowMe(true);
    setQuery(place.label);
    setSelectedPlace({ lat: place.lat, lng: place.lng });
    flyTo(place.lat, place.lng, 12);
  };

  useEffect(() => {
    if (!pickerOpen) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pickerOpen]);

  const me = showMe && selectedPlace ? selectedPlace : null;

  if (!laptopScreen) {
    return (
      <div className="ex-center" role="status">
        <div className="ex-spinner" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="ex-mapview">
      <div className="ex-mapview__panel">
        <div className="ex-mapview__top">
          <div className="ex-mapview__title-row">
            <h1 className="ex-title ex-title--sm">Explore map</h1>
            <Link href="/explore" className="ex-link">Browse by state</Link>
          </div>
          <PlaceSearch
            inputId="ex-map-search"
            value={query}
            onChange={(value) => {
              setQuery(value);
              if (!value) setSelectedPlace(null);
            }}
            onPick={pickPlace}
            onClear={clearSearch}
          />
          <KindFilter kind={kind} onChange={setKind} />
          <div className="ex-chips ex-chips--scroll" role="group" aria-label="Shop categories">
            <button
              type="button"
              className={`ex-chip${!category ? " is-selected" : ""}`}
              aria-pressed={!category}
              onClick={() => setCategory(null)}
            >
              <IoGridOutline size={14} /> All
            </button>
            {categoryOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`ex-chip${category === option.key ? " is-selected" : ""}`}
                aria-pressed={category === option.key}
                onClick={() => setCategory(category === option.key ? null : option.key)}
              >
                <IoStorefrontOutline size={14} /> {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ex-mapview__list-head">
          <div>
            <h2 className="ex-section__title ex-section__title--sm">Shops in this area</h2>
            <p className="ex-muted ex-muted--tight">
              <strong>{visibleShops.length}</strong> {visibleShops.length === 1 ? "shop nearby" : "shops nearby"}
            </p>
          </div>
          <Link
            href="/explore/shops?area=1"
            className="ex-iconbtn"
            onClick={() => storeAreaShopIds(visibleShops.map((item) => item.shop.id))}
            aria-label="See all shops in this area"
          >
            <IoArrowForward size={18} />
          </Link>
        </div>

        <div className="ex-mapview__list">
          {loading ? (
            <div className="ex-center" role="status"><div className="ex-spinner" aria-label="Loading shops" /></div>
          ) : error ? (
            <div className="ex-center" role="alert">
              <p className="ex-muted">{error}</p>
              <button type="button" className="ex-btn" onClick={() => void reload()}>Try again</button>
            </div>
          ) : visibleShops.length === 0 ? (
            <p className="ex-muted ex-mapview__empty">No shops in this part of the map.</p>
          ) : (
            visibleShops.map((item) => <ShopCard key={`map-${item.shop.id}`} shop={item.shop} />)
          )}
        </div>
      </div>

      <div className="ex-map">
        <ExploreMapSurface pins={mapShops} me={me} focus={focus} onRegion={setRegion} onReady={setMap} />
        <div className="ex-map__controls">
          <button
            type="button"
            className="ex-map__btn"
            onClick={goToMyLocation}
            disabled={locating}
            aria-label="Show my location"
          >
            {locating ? <span className="ex-spinner ex-spinner--sm" /> : <IoLocate size={22} />}
          </button>
          <div className="ex-map__zoom">
            <button type="button" className="ex-map__btn" onClick={() => map?.zoomIn()} aria-label="Zoom in">
              <IoAdd size={22} />
            </button>
            <button type="button" className="ex-map__btn" onClick={() => map?.zoomOut()} aria-label="Zoom out">
              <IoRemove size={22} />
            </button>
          </div>
        </div>
      </div>

      {pickerOpen ? (
        <div className="ex-modal" role="presentation" onClick={() => setPickerOpen(false)}>
          <div
            className="ex-modal__card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ex-picker-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className="ex-iconbtn ex-modal__close" onClick={() => setPickerOpen(false)} aria-label="Close">
              <IoClose size={18} />
            </button>
            <div className="ex-modal__icon"><IoLocationOutline size={32} /></div>
            <h2 id="ex-picker-title" className="ex-modal__title">Set your location</h2>
            <p className="ex-muted ex-modal__body">
              We could not read your position. Type a city or area and choose a suggestion so shops near you can show on the map.
            </p>
            <PlaceSearch
              inputId="ex-picker-search"
              value={pickerQuery}
              onChange={setPickerQuery}
              onPick={pickFromModal}
              autoFocus
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
