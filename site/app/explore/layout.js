import ExploreShell from "../../components/explore/ExploreShell";

export const metadata = {
  title: "Explore shops | DeeDyte",
  description: "Explore trusted shops near you on DeeDyte — browse by state or search the map.",
};

/** Explore (`/explore/*`). The shell holds the header and shared shop data. */
export default function ExploreLayout({ children }) {
  return <ExploreShell>{children}</ExploreShell>;
}
