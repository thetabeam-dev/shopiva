import { pageMetadata } from "../../lib/siteNavigation";

export const metadata = pageMetadata({
  title: "Contact DeeDyte",
  description:
    "Get in touch with the DeeDyte team about shopping, selling, partnerships, or support.",
  path: "/contact",
});

export default function ContactLayout({ children }) {
  return children;
}
