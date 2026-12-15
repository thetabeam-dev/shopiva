import { pageMetadata } from "../../lib/siteNavigation";

export const metadata = pageMetadata({
  title: "Terms of Use — DeeDyte",
  description:
    "Terms of Use for DeeDyte’s website, mobile apps, and marketplace. Rules for buyers and sellers.",
  path: "/terms-of-use",
});

export default function TermsOfUseLayout({ children }) {
  return children;
}
