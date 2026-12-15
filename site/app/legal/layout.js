import { pageMetadata } from "../../lib/siteNavigation";

export const metadata = pageMetadata({
  title: "Legal — DeeDyte",
  description:
    "DeeDyte legal documents: privacy policy, terms of use, how to use the marketplace, and contact.",
  path: "/legal",
});

export default function LegalLayout({ children }) {
  return children;
}
