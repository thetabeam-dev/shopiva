import { Suspense } from "react";
import ExploreShops from "../../../components/explore/ExploreShops";

export const metadata = { title: "Shops | DeeDyte" };

export default function ExploreShopsPage() {
  return (
    <Suspense fallback={<p className="ex-muted">Loading…</p>}>
      <ExploreShops />
    </Suspense>
  );
}
