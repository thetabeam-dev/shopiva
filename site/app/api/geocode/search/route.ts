/**
 * Place search API route (Explore map)
 *
 * Forward geocoding for Nigerian places via OpenStreetMap Nominatim — the web
 * counterpart of the app's TomTom place suggestions. Proxied here so the
 * request carries a proper User-Agent and the browser avoids CORS.
 *
 * @module app/api/geocode/search
 */

import { NextRequest, NextResponse } from "next/server";

type NominatimRow = {
  place_id?: number | string;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
};

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") || "").trim();
  if (q.length < 2) {
    return NextResponse.json({ places: [] });
  }
  try {
    const url =
      "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ng&limit=6" +
      `&q=${encodeURIComponent(q.slice(0, 120))}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "DeeDyte-Explore/1.0 (https://www.deedyte.com)",
        "Accept-Language": "en",
      },
      next: { revalidate: 3600 },
    });
    if (!res.ok) {
      return NextResponse.json({ error: "Location suggestions are unavailable." }, { status: 502 });
    }
    const rows = (await res.json().catch(() => [])) as NominatimRow[];
    const places = (Array.isArray(rows) ? rows : [])
      .map((row) => {
        const lat = Number(row.lat);
        const lng = Number(row.lon);
        const display = String(row.display_name ?? "").trim();
        const parts = display.split(",").map((part) => part.trim()).filter(Boolean);
        const label = String(row.name ?? "").trim() || parts[0] || display;
        const subtitle = parts.slice(1, 4).join(", ");
        return { key: String(row.place_id ?? display), label, subtitle, lat, lng };
      })
      .filter((place) => place.label && Number.isFinite(place.lat) && Number.isFinite(place.lng));
    return NextResponse.json({ places });
  } catch (err) {
    console.error("Geocode search error:", err);
    return NextResponse.json({ error: "Location suggestions are unavailable." }, { status: 500 });
  }
}
