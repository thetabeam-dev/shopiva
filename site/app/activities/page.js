import { redirect } from "next/navigation";

/** `/activities` opens the first activity (orders) */
export default function ActivitiesIndexPage() {
  redirect("/activities/orders");
}
