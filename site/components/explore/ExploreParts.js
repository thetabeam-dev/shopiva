"use client";

/**
 * Explore shared UI
 *
 * `ShopCard` (the app's `ShopBrowseCard`), the horizontal `ShopRow`, the
 * commerce-kind filter and the place search field used by the map and the
 * "set your location" dialog.
 *
 * @module components/explore/ExploreParts
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  IoChevronBack,
  IoChevronForward,
  IoClose,
  IoLocationOutline,
  IoStar,
  IoStarOutline,
} from "react-icons/io5";
import { COMMERCE_KIND_OPTIONS, EDIBLES_SECTION_ENABLED } from "../../lib/commerceKind";
import { recordShopView, searchPlaces, shopCover, shopLogo, shopPlace, shopRating } from "../../lib/explore";
import Image from "next/image";

// ============================================================================
// SHOP CARD
// ============================================================================

/**
 * Banner cover with the logo at the top left, a reviews strip at the bottom
 * left, then the shop name and "City, State".
 * @param {{ shop: any, className?: string, onOpen?: () => void }} props
 */
export function ShopCard({ shop, className = "", onOpen }) {
  const cover = shopCover(shop);
  const logo = shopLogo(shop);
  const place = shopPlace(shop) || "Location unavailable";
  const { rating, count } = shopRating(shop);
  const letter = String(shop?.name || "S").trim().charAt(0).toUpperCase();
  const label = rating > 0 ? `${rating.toFixed(1)}${count > 0 ? ` (${count})` : ""}` : "No reviews yet";
  const slug = String(shop?.slug ?? "").trim();
  const href = slug ? `/store/${encodeURIComponent(slug)}` : "/explore";

  return (
    <Link
      href={href}
      className={`ex-card ${className}`}
      onClick={() => {
        recordShopView(shop?.id);
        onOpen?.();
      }}
      aria-label={`Open ${shop?.name || "shop"}`}
    >
      <div className="ex-card__cover">
        {cover ? (
          <Image src={cover} alt="" loading="lazy" className="ex-card__img" unoptimized width={400} height={400} />
        ) : (
          <div className="ex-card__img ex-card__img--fallback">
            <span>{letter}</span>
          </div>
        )}
        <div className="ex-card__rating">
          {rating > 0 ? <IoStar size={13} color="#e8c547" /> : <IoStarOutline size={13} color="#fff" />}
          <span>{label}</span>
        </div>
        <div className="ex-card__logo">
          {logo ? (
            <Image src={logo} alt="" loading="lazy" unoptimized width={400} height={400} />
          ) : (
            <div className="ex-card__logo-fallback">{letter}</div>
          )}
        </div>
      </div>
      <div className="ex-card__title">{shop?.name || "Shop"}</div>
      <div className="ex-card__sub">{place}</div>
    </Link>
  );
}

// ============================================================================
// ROW (horizontal scroller with arrows on desktop)
// ============================================================================

/** @param {{ shops: any[], keyPrefix?: string }} props */
export function ShopRow({ shops, keyPrefix = "shop" }) {
  const scroller = useRef(null);

  const scrollBy = (direction) => {
    const node = scroller.current;
    if (!node) return;
    node.scrollBy({ left: direction * Math.max(280, node.clientWidth * 0.8), behavior: "smooth" });
  };

  return (
    <div className="ex-row">
      <button type="button" className="ex-row__arrow ex-row__arrow--prev" onClick={() => scrollBy(-1)} aria-label="Scroll back">
        <IoChevronBack size={18} />
      </button>
      <div className="ex-row__track" ref={scroller}>
        {shops.map((shop) => (
          <ShopCard key={`${keyPrefix}-${shop.id}`} shop={shop} className="ex-card--row" />
        ))}
      </div>
      <button type="button" className="ex-row__arrow ex-row__arrow--next" onClick={() => scrollBy(1)} aria-label="Scroll forward">
        <IoChevronForward size={18} />
      </button>
    </div>
  );
}

// ============================================================================
// COMMERCE KIND FILTER
// ============================================================================

/** @param {{ kind: string, onChange: (kind: string) => void }} props */
export function KindFilter({ kind, onChange }) {
  if (!EDIBLES_SECTION_ENABLED) return null;
  return (
    <div className="ex-chips" role="group" aria-label="Shop type">
      {COMMERCE_KIND_OPTIONS.map((option) => (
        <button
          key={option.key}
          type="button"
          className={`ex-chip${kind === option.key ? " is-selected" : ""}`}
          aria-pressed={kind === option.key}
          title={option.description}
          onClick={() => onChange(option.key)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ============================================================================
// PLACE SEARCH
// ============================================================================

/**
 * Text field with debounced place suggestions (Nigeria).
 * @param {Object} props
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {(place: { label: string, subtitle: string, lat: number, lng: number }) => void} props.onPick
 * @param {() => void} [props.onClear]
 * @param {boolean} [props.disabled]
 * @param {boolean} [props.autoFocus]
 * @param {string} [props.placeholder]
 * @param {string} [props.inputId]
 */
export function PlaceSearch({
  value,
  onChange,
  onPick,
  onClear,
  disabled = false,
  autoFocus = false,
  placeholder = "Start your search",
  inputId,
}) {
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    const search = value.trim();
    if (!open || search.length < 2) {
      setSuggestions([]);
      setError("");
      setBusy(false);
      return undefined;
    }
    const controller = new AbortController();
    setBusy(true);
    const timer = setTimeout(() => {
      searchPlaces(search, controller.signal)
        .then((rows) => {
          setError("");
          setSuggestions(rows);
          setBusy(false);
        })
        .catch((cause) => {
          if (cause?.name === "AbortError") return;
          setSuggestions([]);
          setBusy(false);
          setError(cause instanceof Error ? cause.message : "Location suggestions are unavailable.");
        });
    }, 320);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, open]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const pick = (place) => {
    setOpen(false);
    setSuggestions([]);
    onPick(place);
  };

  return (
    <div className="ex-place" ref={rootRef}>
      <label className="ex-search" htmlFor={inputId}>
        <IoLocationOutline size={18} color="#8a8a8a" />
        <input
          id={inputId}
          type="text"
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && suggestions[0]) {
              event.preventDefault();
              pick(suggestions[0]);
            }
            if (event.key === "Escape") setOpen(false);
          }}
        />
        {value && onClear ? (
          <button type="button" className="ex-search__clear" onClick={onClear} aria-label="Clear location search">
            <IoClose size={18} />
          </button>
        ) : null}
      </label>
      {open && (suggestions.length > 0 || error || (busy && value.trim().length >= 2)) ? (
        <div className="ex-suggest" role="listbox">
          {error ? <div className="ex-suggest__note">{error}</div> : null}
          {!error && busy && suggestions.length === 0 ? <div className="ex-suggest__note">Searching…</div> : null}
          {suggestions.map((option) => (
            <button
              type="button"
              key={option.key}
              className="ex-suggest__row"
              role="option"
              aria-selected="false"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(option)}
            >
              <IoLocationOutline size={16} color="#00926e" />
              <div className="ex-suggest__copy">
                <div className="ex-suggest__label">{option.label}</div>
                {option.subtitle ? <div className="ex-suggest__subtitle">{option.subtitle}</div> : null}
              </div>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
