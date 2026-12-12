import { redirect } from "next/navigation";

/** @deprecated About lives on the homepage. */
export default function AboutRedirect() {
  redirect("/");
}
