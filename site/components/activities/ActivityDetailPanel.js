"use client";

/**
 * Activity Detail Panel Component
 *
 * Shows the detail for whichever record is selected (an order, a return or a dispute),
 * each with the layout of the matching mobile app screen.
 *
 * @module components/activities/ActivityDetailPanel
 */

import { DETAIL_KINDS, useActivityDetail } from "./ActivityDetailContext";
import DisputeDetailPanel from "./DisputeDetailPanel";
import OrderDetailPanel from "./OrderDetailPanel";
import ReturnDetailPanel from "./ReturnDetailPanel";
import ReviewWritePanel from "./ReviewWritePanel";

/** Detail panel per record kind */
const PANELS = {
  [DETAIL_KINDS.order]: OrderDetailPanel,
  [DETAIL_KINDS.return]: ReturnDetailPanel,
  [DETAIL_KINDS.dispute]: DisputeDetailPanel,
  [DETAIL_KINDS.review]: ReviewWritePanel,
};

/** @returns {JSX.Element | null} */
export default function ActivityDetailPanel() {
  const { selected, closeDetail } = useActivityDetail();
  if (!selected) return null;

  const Panel = PANELS[selected.kind];
  // Keyed so switching records starts a fresh load
  return Panel ? <Panel key={`${selected.kind}-${selected.id}`} id={selected.id} data={selected.data} onClose={closeDetail} /> : null;
}
