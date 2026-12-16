import ActivitiesShell from "../../components/activities/ActivitiesShell";

export const metadata = {
  title: "Activities | DeeDyte — Making Commerce Safe For Everyone",
  description:
    "Track your DeeDyte orders, returns and disputes in one place — Making Commerce Safe For Everyone.",
  robots: { index: false, follow: false },
};

export default function ActivitiesLayout({ children }) {
  return <ActivitiesShell>{children}</ActivitiesShell>;
}
