import { redirect } from "next/navigation";

/** Legacy `/about` URLs go to the homepage. */
export default function AboutRedirect() {
  redirect("/");
}
