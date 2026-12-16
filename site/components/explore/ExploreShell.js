"use client";

/**
 * Explore Shell
 *
 * Shared chrome for the Explore routes (`/explore`, `/explore/shops`,
 * `/explore/map`): the buyer header and one `ExploreProvider`, so shops load
 * once while moving between the browse, list and map screens.
 *
 * @module components/explore/ExploreShell
 */

import { usePathname } from "next/navigation";
import CustomerHeader from "../customers/Header";
import CustomerHeaderHead from "../customers/HeaderHead";
import { ExploreProvider } from "./ExploreContext";
import "../../app/styles/xxl.css";
import "./explore.css";

/** @param {{ children: React.ReactNode }} props */
export default function ExploreShell({ children }) {
  const pathname = usePathname() || "";
  const view = pathname.replace(/\/+$/, "").endsWith("/map") ? "map" : "browse";

  return (
    <ExploreProvider>
      <div className="buyer-head">
        <CustomerHeaderHead />
        <CustomerHeader />
      </div>
      <div className="ex-page" data-view={view}>
        <div className={view === "map" ? "ex-root ex-root--wide" : "ex-root"}>{children}</div>
      </div>
    </ExploreProvider>
  );
}
