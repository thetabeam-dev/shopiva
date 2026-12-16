"use client";

/**
 * Wallet Context
 *
 * Loads the signed-in user, the wallet and its transactions once for every
 * wallet screen (they share the provider through the route layout), keeps them
 * fresh through `wallet_credited` socket events, window focus and a light poll.
 *
 * @module components/wallet/WalletContext
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  buildWalletInsights,
  fetchWallet,
  fetchWalletTransactions,
  fetchWalletUser,
  subscribeWalletCredited,
} from "../../lib/wallet";

const POLL_MS = 30000;

const WalletContext = createContext(null);

/**
 * @param {Object} props
 * @param {"customer"|"entrepreneur"} props.role
 * @param {string} props.base - Route base (`/wallet` or `/entrepreneur/wallet`)
 * @param {React.ReactNode} props.children
 */
export function WalletProvider({ role, base, children }) {
  const [user, setUser] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const [row, list] = await Promise.all([fetchWallet(role), fetchWalletTransactions(role)]);
      if (!alive.current) return;
      setWallet(row);
      setTransactions(list);
      setError("");
    } catch (err) {
      if (!alive.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [role]);

  // Initial load
  useEffect(() => {
    alive.current = true;
    fetchWalletUser(role)
      .then((next) => alive.current && setUser(next))
      .catch(() => {});
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [role, refresh]);

  // Live credits + focus/poll fallback
  useEffect(() => {
    let unsubscribe = () => {};
    let cancelled = false;
    subscribeWalletCredited(role, (payload) => {
      const kobo = Number(payload?.balance_kobo);
      if (Number.isFinite(kobo)) setWallet((current) => ({ ...(current ?? {}), balance_kobo: kobo }));
      if (Array.isArray(payload?.transactions)) setTransactions(payload.transactions);
    }).then((off) => {
      if (cancelled) off();
      else unsubscribe = off;
    });

    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);

    return () => {
      cancelled = true;
      unsubscribe();
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [role, refresh]);

  const balanceKobo = Number(wallet?.balance_kobo);
  const balance = Number.isFinite(balanceKobo) ? balanceKobo / 100 : 0;
  const insights = useMemo(
    () => buildWalletInsights(transactions, Number.isFinite(balanceKobo) ? balanceKobo : 0),
    [transactions, balanceKobo]
  );

  const value = useMemo(
    () => ({
      role,
      base,
      user,
      wallet,
      transactions,
      insights,
      balance,
      address: String(wallet?.address ?? "").trim(),
      hasPin: Boolean(wallet?.has_pin),
      loading,
      refreshing,
      error,
      refresh,
    }),
    [role, base, user, wallet, transactions, insights, balance, loading, refreshing, error, refresh]
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

/** @returns {Record<string, any>} */
export function useWallet() {
  const value = useContext(WalletContext);
  if (!value) throw new Error("useWallet must be used inside <WalletProvider>");
  return value;
}
