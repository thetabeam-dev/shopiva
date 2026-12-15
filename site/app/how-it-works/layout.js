import { pageMetadata } from "../../lib/siteNavigation";

export const metadata = pageMetadata({
  title: "How to Use DeeDyte — Safer Local Shopping",
  description:
    "How to use DeeDyte: explore shops, chat with vendors, and complete purchases with escrow protection.",
  path: "/how-it-works",
});

export default function HowItWorksLayout({ children }) {
  return children;
}
