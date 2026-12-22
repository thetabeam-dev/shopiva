import DeferredInstallLanding from "@/components/DeferredInstallLanding";

export default async function ReferralInstallPage({ params }) {
  const resolved = params && typeof params.then === "function" ? await params : params;
  const referralCode = String(resolved?.referralCode ?? "").trim();
  return (
    <DeferredInstallLanding
      destination={`/referral/${encodeURIComponent(referralCode)}`}
      title="Join DeeDyte"
      message={`Copy this invite${referralCode ? ` (${referralCode})` : ""} and install DeeDyte. The app will keep the referral after install.`}
    />
  );
}
