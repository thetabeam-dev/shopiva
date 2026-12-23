"use client";

/**
 * Wallet Shell
 *
 * One wallet experience for both roles. Mounted by the route layouts
 * (`/wallet/*` for customers, `/entrepreneur/wallet/*` for vendors) so the
 * wallet data persists while moving between screens. The pathname below the
 * base picks the screen, mirroring the app's `Wallet` stack navigator.
 *
 * @module components/wallet/WalletShell
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IoHomeOutline, IoReceiptOutline } from "react-icons/io5";
import logo_img from "../../images/Deedyte.png";
import { WalletProvider, useWallet } from "./WalletContext";
import EntrepreneurLoadingBackdrop from "../entrepreneur/EntrepreneurLoadingBackdrop";
import WalletHome from "./WalletHome";
import WalletTopUp from "./WalletTopUp";
import WalletSend from "./WalletSend";
import WalletWithdraw from "./WalletWithdraw";
import WalletHistory from "./WalletHistory";
import WalletPayout from "./WalletPayout";
import { WalletPinChange, WalletPinCreate, WalletPinRecovery, WalletSettings } from "./WalletSettings";
import "./wallet.css";
import Image from "next/image";

/** Sub-path → screen (same names as the app's wallet stack) */
const VIEWS = {
  "": WalletHome,
  "/topup": WalletTopUp,
  "/send": WalletSend,
  "/withdraw": WalletWithdraw,
  "/history": WalletHistory,
  "/settings": WalletSettings,
  "/payout": WalletPayout,
  "/pin": WalletPinCreate,
  "/pin/change": WalletPinChange,
  "/pin/recovery": WalletPinRecovery,
};

/**
 * @param {Object} props
 * @param {"customer"|"entrepreneur"} props.role
 * @param {string} props.base - `/wallet` or `/entrepreneur/wallet`
 */
function WalletLoadingBackdrop() {
  const { loading } = useWallet();
  if (!loading) return null;
  return <EntrepreneurLoadingBackdrop text="Loading wallet..." />;
}

export default function WalletShell({ role, base }) {
  const pathname = usePathname() || base;
  const sub = pathname.startsWith(base) ? pathname.slice(base.length).replace(/\/+$/, "") : "";
  const View = VIEWS[sub];

  return (
    <WalletProvider role={role} base={base}>
      <WalletLoadingBackdrop />
      <div className="wl-page" data-role={role}>
        <div className="wl-root">
          {role === "customer" ? (
            <div className="wl-topbar">
              <Link href="/" className="wl-brand" aria-label="DeeDyte home">
                <Image src={logo_img} alt="" />
                <span>DeeDyte</span>
              </Link>
              <div className="wl-topbar__nav" role="navigation" aria-label="Wallet navigation">
                <Link href="/activities/orders">
                  <IoReceiptOutline size={16} /> Orders
                </Link>
                <Link href="/">
                  <IoHomeOutline size={16} /> Home
                </Link>
              </div>
            </div>
          ) : null}
          {View ? (
            <View />
          ) : (
            <div className="wl-card wl-narrow">
              <h1 className="wl-head__title">Page not found</h1>
              <p className="wl-muted">That wallet screen does not exist.</p>
              <Link href={base} className="wl-btn">Back to wallet</Link>
            </div>
          )}
        </div>
      </div>
    </WalletProvider>
  );
}
