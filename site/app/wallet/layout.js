import WalletShell from "../../components/wallet/WalletShell";

export const metadata = {
  title: "Wallet | DeeDyte",
  description: "Top up, send, withdraw and track your DeeDyte wallet.",
  robots: { index: false, follow: false },
};

/** Customer wallet (`/wallet/*`). The shell picks the screen from the pathname. */
export default function WalletLayout() {
  return <WalletShell role="customer" base="/wallet" />;
}
