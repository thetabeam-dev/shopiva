import { pageMetadata } from "../../../lib/siteNavigation";

export const metadata = {
  ...pageMetadata({
    title: "Account Deletion — DeeDyte",
    description:
      "Request permanent deletion of your DeeDyte account and associated personal data.",
    path: "/account/delete",
  }),
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
};

export default function AccountDeleteLayout({ children }) {
  return children;
}
