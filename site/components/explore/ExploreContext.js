"use client";

/**
 * Explore Context
 *
 * Loads every discoverable shop (and the signed-in buyer's recently viewed
 * shops) once for all Explore screens, which share the provider through
 * `app/explore/layout.js`. Also holds the Edibles / Non-edibles filter, which
 * the app keeps in `commerceKindSlice`.
 *
 * @module components/explore/ExploreContext
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getVendorsOnMapByCategory } from "../../lib/productApi";
import { EDIBLES_SECTION_ENABLED, shopMatchesCommerceKind } from "../../lib/commerceKind";
import { fetchRecentlyViewedShops, readStoredCommerceKind, storeCommerceKind } from "../../lib/explore";

const ExploreContext = createContext(null);

/** @param {{ children: React.ReactNode }} props */
export function ExploreProvider({ children }) {
  const [vendors, setVendors] = useState([]);
  const [recentShops, setRecentShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [kind, setKindState] = useState(EDIBLES_SECTION_ENABLED ? "all" : "non_edible");

  useEffect(() => {
    setKindState(readStoredCommerceKind());
  }, []);

  const setKind = useCallback((next) => {
    if (!EDIBLES_SECTION_ENABLED) return;
    setKindState(next);
    storeCommerceKind(next);
  }, []);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const rows = await getVendorsOnMapByCategory("");
      setVendors(Array.isArray(rows) ? rows : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load shops.");
      if (!isRefresh) setVendors([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadRecent = useCallback(async () => {
    setRecentShops(await fetchRecentlyViewedShops());
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  // recently viewed changes whenever the visitor returns to the tab/page
  useEffect(() => {
    void loadRecent();
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadRecent();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [loadRecent]);

  const kindVendors = useMemo(
    () => vendors.filter((shop) => shopMatchesCommerceKind(shop, kind)),
    [vendors, kind],
  );
  const kindRecentShops = useMemo(
    () => recentShops.filter((shop) => shopMatchesCommerceKind(shop, kind)),
    [recentShops, kind],
  );

  const value = useMemo(
    () => ({
      vendors,
      kindVendors,
      recentShops,
      kindRecentShops,
      loading,
      refreshing,
      error,
      kind,
      setKind,
      reload: () => load(true),
      reloadRecent: loadRecent,
    }),
    [vendors, kindVendors, recentShops, kindRecentShops, loading, refreshing, error, kind, setKind, load, loadRecent],
  );

  return <ExploreContext.Provider value={value}>{children}</ExploreContext.Provider>;
}

export function useExplore() {
  const value = useContext(ExploreContext);
  if (!value) throw new Error("useExplore must be used inside <ExploreProvider>");
  return value;
}
