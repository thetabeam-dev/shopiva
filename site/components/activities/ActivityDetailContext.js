"use client";

/**
 * Activity Detail Context
 *
 * Shares which record (an order, a return, a dispute or a product to review) is open in the detail panel
 * between the lists (which open it) and the shell (which renders it beside / over the list).
 *
 * @module components/activities/ActivityDetailContext
 */

import { createContext, useCallback, useContext, useMemo, useState } from "react";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Kinds of record the detail panel can show */
export const DETAIL_KINDS = { order: "order", return: "return", dispute: "dispute", review: "review" };

const ActivityDetailContext = createContext({
  selected: null,
  openDetail: () => {},
  closeDetail: () => {},
});

// ============================================================================
// PROVIDER
// ============================================================================

/**
 * @param {Object} props
 * @param {React.ReactNode} props.children
 * @returns {JSX.Element}
 */
export function ActivityDetailProvider({ children }) {
  const [selected, setSelected] = useState(null);

  const openDetail = useCallback((kind, id, data = null) => setSelected({ kind, id: String(id), data }), []);
  const closeDetail = useCallback(() => setSelected(null), []);

  const value = useMemo(
    () => ({ selected, openDetail, closeDetail }),
    [selected, openDetail, closeDetail],
  );

  return <ActivityDetailContext.Provider value={value}>{children}</ActivityDetailContext.Provider>;
}

/**
 * @returns {{
 *   selected: { kind: "order"|"return"|"dispute"|"review", id: string, data: any } | null,
 *   openDetail: (kind: "order"|"return"|"dispute"|"review", id: string|number, data?: any) => void,
 *   closeDetail: () => void,
 * }}
 */
export function useActivityDetail() {
  return useContext(ActivityDetailContext);
}
