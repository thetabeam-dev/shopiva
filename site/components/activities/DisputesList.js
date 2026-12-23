"use client";

/**
 * Disputes List Component
 *
 * Stats, status filters, search and the card grid for the customer's disputes.
 * "See details" opens the dispute in the detail panel.
 *
 * @module components/activities/DisputesList
 */

import { useMemo, useState } from "react";
import { useBuyerDisputes } from "../../lib/buyerActivities";
import { DETAIL_KINDS, useActivityDetail } from "./ActivityDetailContext";
import ActivityStats from "./ActivityStats";
import SiteLoadingBackdrop from "../SiteLoadingBackdrop";
import ActivityToolbar from "./ActivityToolbar";
import { ActivityEmpty, DisputeCard } from "./ActivityCards";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Filter groups (see `disputeGroup` in `lib/buyerActivities`) */
const GROUPS = [
  { id: "open", label: "Open" },
  { id: "escalated", label: "Escalated" },
  { id: "resolved", label: "Resolved" },
];

/** Filter chips, same as the app's dispute list */
const FILTERS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "under_review", label: "Under review" },
  { id: "resolved", label: "Resolved" },
];

// ============================================================================
// COMPONENT
// ============================================================================

/** @returns {JSX.Element} */
export default function DisputesList() {
  const { loading, error, disputes } = useBuyerDisputes();
  const { selected, openDetail } = useActivityDetail();

  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  const countBy = (group) => disputes.filter((d) => d.group === group).length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return disputes.filter((d) => {
      if (filter !== "all" && d.statusKey !== filter) return false;
      if (!q) return true;
      return (
        d.ref.toLowerCase().includes(q) ||
        d.orderNo.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        d.reason.toLowerCase().includes(q)
      );
    });
  }, [disputes, filter, query]);

  const stats = [
    { label: "Total disputes", value: disputes.length },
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
        placeholder="Search disputes…"
      />

      {error ? (
        <ActivityEmpty message={error} role="alert" />
      ) : loading ? (
        <SiteLoadingBackdrop text="Loading disputes..." />
      ) : visible.length === 0 ? (
        <ActivityEmpty message="No disputes tied to your account." />
      ) : (
        <div className="act-grid">
          {visible.map((dispute) => (
            <DisputeCard
              key={dispute.id}
              dispute={dispute}
              selected={selected?.kind === DETAIL_KINDS.dispute && selected.id === dispute.id}
              onOpen={(id) => openDetail(DETAIL_KINDS.dispute, id)}
            />
          ))}
        </div>
      )}
    </>
  );
}
