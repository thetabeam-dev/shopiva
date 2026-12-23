"use client";

/**
 * Orders List Component
 *
 * Stats, status filters, search and the card grid for the customer's orders.
 * "See details" opens the order in the detail panel.
 *
 * @module components/activities/OrdersList
 */

import { useEffect, useMemo, useState } from "react";
import { API_BACKEND } from "../../reusables/shopBackendAuth";
import { useBuyerOrders } from "../../lib/buyerActivities";
import { STATUS_THEME } from "../../lib/orderDetailUi";
import SiteLoadingBackdrop from "../SiteLoadingBackdrop";
import { DETAIL_KINDS, useActivityDetail } from "./ActivityDetailContext";
import ActivityStats from "./ActivityStats";
import ActivityToolbar from "./ActivityToolbar";
import { ActivityEmpty, OrderCard } from "./ActivityCards";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Copy and the statuses used for stats / filters */
const SECTION = {
  totalLabel: "Total orders",
  statuses: [
    { id: "waiting", label: "Waiting" },
    { id: "delivered", label: "Delivered" },
    { id: "canceled", label: "Canceled" },
  ],
  placeholder: "Search orders…",
  empty: "No orders here yet.",
};

/** Filter chips: "All" plus every order status, as in the app's order list */
const FILTERS = [
  { id: "all", label: "All" },
  ...Object.entries(STATUS_THEME).map(([id, theme]) => ({ id, label: theme.label })),
];

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @returns {JSX.Element}
 */
export default function OrdersList() {
  const section = SECTION;
  const { loading, orders: source } = useBuyerOrders();
  const { selected, openDetail } = useActivityDetail();

  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  // WhatsApp "View order" can land here with a signed token, including links
  // already sent before the dedicated login page. Sign the buyer in from that
  // token, then open the same detail as a tap on the order.
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("t")?.trim() || "";
    if (!token) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const login = await fetch("/api/auth/whatsapp/order-exchange", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ token }),
        });
        const loginData = await login.json().catch(() => ({}));
        if (!cancelled && login.ok && loginData?.ok) {
          window.dispatchEvent(new Event("customer-session"));
        }
        const res = await fetch(`${API_BACKEND}/l/order/${encodeURIComponent(token)}/resolve`);
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || data?.ok !== true || !data.orderId) return;
        openDetail(DETAIL_KINDS.order, data.orderId);
      } catch {
        // The orders list stays usable when the link is missing or expired.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openDetail]);

  const countBy = (status) => source.filter((o) => o.status === status).length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return source.filter((o) => {
      if (filter !== "all" && o.statusKey !== filter) return false;
      if (!q) return true;
      return o.title.toLowerCase().includes(q) || o.orderNo.toLowerCase().includes(q);
    });
  }, [source, filter, query]);

  const stats = [
    { label: section.totalLabel, value: source.length },
    ...section.statuses.map(({ id, label }) => ({ label, value: countBy(id) })),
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
        placeholder={section.placeholder}
      />

      {loading ? (
        <SiteLoadingBackdrop text="Loading orders..." />
      ) : visible.length === 0 ? (
        <ActivityEmpty message={section.empty} />
      ) : (
        <div className="act-grid">
          {visible.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              selected={selected?.kind === DETAIL_KINDS.order && selected.id === order.id}
              onOpen={(id) => openDetail(DETAIL_KINDS.order, id)}
            />
          ))}
        </div>
      )}
    </>
  );
}
