import { pageMetadata } from "../../lib/siteNavigation";

export const metadata = pageMetadata({
  title: "DeeDyte Pricing — Plans for Vendors",
  description:
    "Start free on DeeDyte, then choose a vendor plan that grows with your shop. Transparent pricing for Nigerian sellers.",
  path: "/pricing",
});

export default function PricingLayout({ children }) {
  return children;
}
