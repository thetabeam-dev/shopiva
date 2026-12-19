"use client";

import { useEffect, useState } from "react";
import { ACTIVITY_UPDATE_EVENT, ensureActivitySocket } from "./activitySocket";

/**
 * Increments when the server pushes an order, return, or dispute update.
 * @param {"order"|"return"|"dispute"} kind
 * @returns {number}
 */
export function useActivityLiveTick(kind) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onUpdate = (event) => {
      const kinds = event.detail?.kinds;
      if (Array.isArray(kinds) && kinds.includes(kind)) setTick((value) => value + 1);
    };
    const start = () => {
      void ensureActivitySocket();
    };
    window.addEventListener(ACTIVITY_UPDATE_EVENT, onUpdate);
    window.addEventListener("customer-session", start);
    start();
    return () => {
      window.removeEventListener(ACTIVITY_UPDATE_EVENT, onUpdate);
      window.removeEventListener("customer-session", start);
    };
  }, [kind]);

  return tick;
}
