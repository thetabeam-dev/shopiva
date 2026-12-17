import { Suspense } from "react";
import CheckoutSuccessPage from "./SuccessView";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <CheckoutSuccessPage />
    </Suspense>
  );
}
