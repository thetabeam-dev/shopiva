import OrdersList from "../../../components/activities/OrdersList";

export const metadata = {
  title: "Orders | Activities | DeeDyte",
  robots: { index: false, follow: false },
};

export default function ActivityOrdersPage() {
  return <OrdersList />;
}
