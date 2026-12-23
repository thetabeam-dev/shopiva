import { Suspense } from "react";
import ExploreShops from "../../../components/explore/ExploreShops";
import SiteLoadingBackdrop from "../../../components/SiteLoadingBackdrop";

export const metadata = { title: "Shops | DeeDyte" };

export default function ExploreShopsPage() {
  return (
    <Suspense fallback={<SiteLoadingBackdrop text="Loading shops..." />}>
      <ExploreShops />
    </Suspense>
  );
}
