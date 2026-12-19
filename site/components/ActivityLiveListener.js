"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { startActivitySockets } from "../lib/activitySocket";

/**
 * Keeps the site joined to the node socket rooms so order, return, and
 * dispute updates arrive on every page, the same way the app stays connected.
 */
export default function ActivityLiveListener() {
  const pathname = usePathname();

  useEffect(() => {
    const start = () => {
      void startActivitySockets();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") start();
    };
    start();
    window.addEventListener("customer-session", start);
    window.addEventListener("focus", start);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("customer-session", start);
      window.removeEventListener("focus", start);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pathname]);

  return null;
}
