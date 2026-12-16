"use client";

/**
 * Wallet History: every transaction (top ups, sends, withdrawals, payments)
 * with a type filter. Updates live through the wallet context.
 *
 * @module components/wallet/WalletHistory
 */

import { useMemo, useState } from "react";
import { IoTimeOutline } from "react-icons/io5";
import { describeTransaction } from "../../lib/wallet";
import { useWallet } from "./WalletContext";
import { PageHead, TransactionRow } from "./WalletParts";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "in", label: "Money in" },
  { key: "out", label: "Money out" },
];

export default function WalletHistory() {
  const { insights, loading } = useWallet();
  const [filter, setFilter] = useState("all");

  const rows = useMemo(
    () =>
      insights.items.filter((item) => {
        if (filter === "all") return true;
        const { credit } = describeTransaction(item.type);
        return filter === "in" ? credit : !credit;
      }),
    [insights.items, filter]
  );

  const trendFor = (item) => {
    const at = new Date(item.created_at).getTime();
    return insights.points.filter((p) => p.t <= at).slice(-8).map((p) => p.v);
  };

  return (
    <div className="wl-stack wl-narrow">
      <PageHead title="History" subtitle="Top ups, sends, withdrawals, and payments." />

      <div className="wl-chips" role="tablist" aria-label="Filter transactions">
        {FILTERS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={`wl-chip${filter === key ? " is-active" : ""}`}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="wl-card">
        {rows.length === 0 ? (
          <div className="wl-empty wl-empty--center">
            <IoTimeOutline size={28} />
            <strong>{loading ? "Loading activity…" : "No activity yet"}</strong>
            <p className="wl-muted">Top ups, sends, withdrawals, and payments will show up here.</p>
          </div>
        ) : (
          <div className="wl-list">
            {rows.map((item) => (
              <TransactionRow key={String(item.id)} item={item} trend={trendFor(item)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
