"use client";

/**
 * Returns List Component
 *
 * Stats, status filters, search and the card grid for the customer's return requests.
 * "See details" opens the return in the detail panel.
 *
 * @module components/activities/ReturnsList
 */

import { useMemo, useState } from "react";
import { useBuyerReturns } from "../../lib/buyerActivities";
import { RETURN_STATUS_THEME } from "../../lib/orderDetailUi";
import { DETAIL_KINDS, useActivityDetail } from "./ActivityDetailContext";
import SiteLoadingBackdrop from "../SiteLoadingBackdrop";
import ActivityStats from "./ActivityStats";
import ActivityToolbar from "./ActivityToolbar";
import { ActivityEmpty, ReturnCard } from "./ActivityCards";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Filter groups (see `returnGroup` in `lib/buyerActivities`) */
const GROUPS = [
  { id: "pending", label: "Pending" },
  { id: "active", label: "In progress" },
  { id: "delivered", label: "Delivered" },
  { id: "canceled", label: "Canceled" },
];

/** Filter chips: "All" plus every return status, as in the app's return list ("Cancelled" once) */
const FILTERS = [
  { id: "all", label: "All" },
  ...Object.entries(RETURN_STATUS_THEME)
    .filter(([id]) => id !== "return_cancelled")
    .map(([id, theme]) => ({ id, label: theme.label })),
];

// ============================================================================
// COMPONENT
// ============================================================================

/** @returns {JSX.Element} */
export default function ReturnsList() {
  const { loading, returns } = useBuyerReturns();
  const { selected, openDetail } = useActivityDetail();

  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  const countBy = (group) => returns.filter((r) => r.group === group).length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return returns.filter((r) => {
      if (filter !== "all") {
        const key = r.statusKey === "return_cancelled" ? "return_cancellation" : r.statusKey;
        if (key !== filter) return false;
      }
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.returnNo.toLowerCase().includes(q) ||
        r.orderNo.toLowerCase().includes(q)
      );
    });
  }, [returns, filter, query]);

  const stats = [
    { label: "Total returns", value: returns.length },
    ...GROUPS.map(({ id, label }) => ({ label, value: countBy(id) })),
  ];

  return (
    <>
      <ActivityStats stats={stats} />
      <ActivityToolbar
        filters={FILTERS}
        activeFilter={filter}
        onFilter={setFilter}
        query={query}
        onQuery={setQuery}
        placeholder="Search returns…"
      />

      {loading ? (
        <SiteLoadingBackdrop text="Loading returns..." />
      ) : visible.length === 0 ? (
        <ActivityEmpty message="No return requests yet." />
      ) : (
        <div className="act-grid">
          {visible.map((item) => (
            <ReturnCard
              key={item.id}
              item={item}
              selected={selected?.kind === DETAIL_KINDS.return && selected.id === item.id}
              onOpen={(id) => openDetail(DETAIL_KINDS.return, id)}
            />
          ))}
        </div>
      )}
    </>
  );
}
