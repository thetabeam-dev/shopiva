"use client";

/**
 * Explore map surface (Leaflet / OpenStreetMap)
 *
 * The web counterpart of the app's native `ExploreMapSurface`: shop pins, the
 * visitor's own marker, programmatic fly-to and a bounds callback so the
 * parent can list the shops in view. Loaded with `next/dynamic` (`ssr: false`).
 *
 * @module components/explore/ExploreMapSurface
 */

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { recordShopView, shopPlace } from "../../lib/explore";

/** SW / NE corners approximating Nigeria (lat, lng) */
const NIGERIA_BOUNDS = [
  [4.02, 2.67],
  [13.95, 14.68],
];

const escapeHtml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const iconCache = new Map();

/** Green dot + shop name pill */
function pinIcon(name) {
  const label = String(name || "Shop");
  if (iconCache.has(label)) return iconCache.get(label);
  const short = label.length > 16 ? `${label.slice(0, 14)}…` : label;
  const icon = L.divIcon({
    className: "ex-pin-wrap",
    html: `<div class="ex-pin" role="img" aria-label="${escapeHtml(label)}"><span class="ex-pin__dot"></span><span class="ex-pin__name">${escapeHtml(short)}</span></div>`,
    iconSize: [104, 44],
    iconAnchor: [52, 36],
  });
  iconCache.set(label, icon);
  return icon;
}

const meIcon = L.divIcon({
  className: "ex-me-wrap",
  html: '<div class="ex-me" aria-label="Your location"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

/** Hands the Leaflet map to the parent (zoom buttons) */
function MapHandle({ onReady }) {
  const map = useMap();
  useEffect(() => {
    onReady?.(map);
    return () => onReady?.(null);
  }, [map, onReady]);
  return null;
}

/** Fly to `focus` whenever its `tick` changes */
function MapFocus({ focus }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    map.invalidateSize();
    map.flyTo([focus.lat, focus.lng], focus.zoom ?? 12, { duration: 0.9 });
  }, [focus?.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Reports the visible region after every move (and once on load) */
function BoundsReporter({ onRegion }) {
  const map = useMap();
  const report = () => {
    const bounds = map.getBounds();
    const center = bounds.getCenter();
    onRegion?.({
      lat: center.lat,
      lng: center.lng,
      latHalf: (bounds.getNorth() - bounds.getSouth()) / 2,
      lngHalf: (bounds.getEast() - bounds.getWest()) / 2,
    });
  };
  useMapEvents({ moveend: report });
  useEffect(() => {
    map.whenReady(report);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Leaflet needs a size refresh when the pane resizes */
function MapResize() {
  const map = useMap();
  useEffect(() => {
    const tick = () => map.invalidateSize();
    const parent = map.getContainer()?.parentElement;
    window.addEventListener("resize", tick);
    const observer = typeof ResizeObserver !== "undefined" && parent ? new ResizeObserver(tick) : null;
    if (observer && parent) observer.observe(parent);
    requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("resize", tick);
      observer?.disconnect();
    };
  }, [map]);
  return null;
}

/**
 * @param {Object} props
 * @param {{ shop: any, coordinate: { lat: number, lng: number } }[]} props.pins
 * @param {{ lat: number, lng: number } | null} props.me
 * @param {{ lat: number, lng: number, zoom?: number, tick: number } | null} props.focus
 * @param {(region: { lat: number, lng: number, latHalf: number, lngHalf: number }) => void} props.onRegion
 * @param {(map: any) => void} props.onReady
 */
export default function ExploreMapSurface({ pins, me, focus, onRegion, onReady }) {
  const markers = useMemo(
    () =>
      pins.map(({ shop, coordinate }) => (
        <Marker key={shop.id} position={[coordinate.lat, coordinate.lng]} icon={pinIcon(shop.name)}>
          <Popup>
            <div className="ex-popup">
              <div className="ex-popup__title">{shop.name || "Shop"}</div>
              {shopPlace(shop) ? <div className="ex-popup__line">{shopPlace(shop)}</div> : null}
              {shop.slug ? (
                <Link
                  href={`/store/${encodeURIComponent(shop.slug)}`}
                  className="ex-popup__visit"
                  onClick={() => recordShopView(shop.id)}
                >
                  Visit shop
                </Link>
              ) : null}
            </div>
          </Popup>
        </Marker>
      )),
    [pins],
  );

  return (
    <MapContainer
      bounds={NIGERIA_BOUNDS}
      boundsOptions={{ padding: [20, 20] }}
      className="ex-map__leaflet"
      scrollWheelZoom
      zoomControl={false}
      attributionControl
    >
      <MapHandle onReady={onReady} />
      <MapResize />
      <BoundsReporter onRegion={onRegion} />
      <MapFocus focus={focus} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {markers}
      {me ? <Marker position={[me.lat, me.lng]} icon={meIcon} zIndexOffset={1000} /> : null}
    </MapContainer>
  );
}
