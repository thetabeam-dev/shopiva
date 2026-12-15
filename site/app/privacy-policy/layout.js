import { pageMetadata } from "../../lib/siteNavigation";

export const metadata = pageMetadata({
  title: "Privacy Policy — DeeDyte",
  description:
    "How DeeDyte collects, uses, shares, and protects personal information for customers and vendors.",
  path: "/privacy-policy",
});

export default function PrivacyPolicyLayout({ children }) {
  return children;
}
