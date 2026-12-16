import WalletShell from "../../../components/wallet/WalletShell";

export const metadata = {
  title: "Wallet | DeeDyte",
  robots: { index: false, follow: false },
};

/** Vendor wallet (`/entrepreneur/wallet/*`). The shell picks the screen from the pathname. */
export default function EntrepreneurWalletLayout() {
  return <WalletShell role="entrepreneur" base="/entrepreneur/wallet" />;
}
