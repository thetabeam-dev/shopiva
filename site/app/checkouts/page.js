import { Suspense } from "react";
import CheckoutPage from "./CheckoutForm";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <CheckoutPage />
    </Suspense>
  );
}
