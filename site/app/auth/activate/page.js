import { Suspense } from "react";
import ActivateAccountClient from "./ActivateAccountClient";

export const dynamic = "force-dynamic";

export default function ActivateAccountPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-muted">Loading…</div>}>
      <ActivateAccountClient />
    </Suspense>
  );
}
