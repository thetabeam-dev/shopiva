"use client";

/**
 * Wallet Home
 *
 * Brand summary card (balance, 7-day change, address), the four app
 * actions (Top up / Send / Withdraw / History), the Deedyte account details and
 * the recent activity list — same content as the app's `Wallet` screen.
 *
 * @module components/wallet/WalletHome
 */

import Link from "next/link";
import {
  IoAdd,
  IoArrowDown,
  IoArrowUp,
  IoCheckmark,
  IoCopyOutline,
  IoRefresh,
  IoReceiptOutline,
  IoSettingsOutline,
  IoTimeOutline,
} from "react-icons/io5";
import { formatKobo, formatNairaValue, splitNaira } from "../../lib/wallet";
import { useWallet } from "./WalletContext";
import { TransactionRow, useCopy } from "./WalletParts";

const ACTIONS = [
  { path: "/topup", label: "Top up", Icon: IoAdd },
  { path: "/send", label: "Send", Icon: IoArrowUp },
  { path: "/withdraw", label: "Withdraw", Icon: IoArrowDown },
  { path: "/history", label: "History", Icon: IoReceiptOutline },
];

export default function WalletHome() {
  const { base, wallet, balance, address, insights, loading, refreshing, refresh } = useWallet();
  const { copied, copy } = useCopy();

  const { whole, cents } = splitNaira(balance);
  const change = insights.weekChangeKobo;
  const up = change >= 0;
  const recent = insights.items.slice(0, 5);
  // balance trend (ascending) for each row's sparkline
  const ascendingPoints = insights.points;

  /** Balance values leading up to a transaction (for the row sparkline) */
  const trendFor = (item) => {
    const at = new Date(item.created_at).getTime();
    const upto = ascendingPoints.filter((p) => p.t <= at).slice(-8);
    return upto.map((p) => p.v);
  };

  return (
    <div className="wl-stack">
      <div className="wl-card wl-summary" aria-labelledby="wl-summary-title">
        <div className="wl-card__bar">
          <h2 id="wl-summary-title" className="wl-card__title">Wallet summary</h2>
          <div className="wl-summary__tools">
            <button type="button" className="wl-tool" onClick={() => void refresh()} disabled={refreshing}>
              <IoRefresh size={16} /> Refresh
            </button>
            <Link href={`${base}/settings`} className="wl-tool">
              <IoSettingsOutline size={16} /> Wallet settings
            </Link>
          </div>
        </div>

        <div className="wl-summary__body">
          <div className="wl-summary__figures">
            <p className="wl-muted">Current balance (NGN)</p>
            <p className={`wl-balance${loading ? " is-loading" : ""}`} aria-live="polite">
              <span>{whole}</span>
              <span className="wl-balance__cents">{cents}</span>
              {refreshing ? <span className="wl-spinner wl-spinner--sm" aria-label="Refreshing" /> : null}
            </p>
            <p className="wl-summary__delta">
              <span className={`wl-chip-delta ${up ? "is-up" : "is-down"}`}>
                {up ? "▲" : "▼"}
                {insights.weekChangePct != null ? ` ${Math.abs(insights.weekChangePct).toFixed(2)}% (7d)` : " (7d)"}
              </span>
              <strong>
                {up ? "+" : "-"}
                {formatKobo(Math.abs(change))}
              </strong>
            </p>

            <button
              type="button"
              className="wl-address"
              onClick={() => copy(address, "address")}
              disabled={!address}
              aria-label="Copy wallet address"
            >
              <span className="wl-address__text">Address {address || "Not available"}</span>
              {copied === "address" ? <IoCheckmark size={16} /> : <IoCopyOutline size={16} />}
            </button>
          </div>
        </div>
      </div>

      <div className="wl-actions" role="group" aria-label="Wallet actions">
        {ACTIONS.map(({ path, label, Icon }) => (
          <Link key={path} href={`${base}${path}`} className="wl-action">
            <span className="wl-action__icon">
              <Icon size={22} />
            </span>
            <span>{label}</span>
          </Link>
        ))}
      </div>

      <div className="wl-grid">
        <div className="wl-card wl-activity" aria-labelledby="wl-activity-title">
          <div className="wl-card__bar">
            <div>
              <h2 id="wl-activity-title" className="wl-card__title">Recent activity</h2>
              <p className="wl-muted wl-muted--tight">Top ups, sends, and payments</p>
            </div>
            <Link href={`${base}/history`} className="wl-pill-link">
              see all
            </Link>
          </div>
          {recent.length === 0 ? (
            <div className="wl-empty">
              <IoTimeOutline size={24} />
              <div>
                <strong>{loading ? "Loading activity…" : "No activity yet"}</strong>
                <p className="wl-muted">Top ups and transfers will show up here.</p>
              </div>
            </div>
          ) : (
            <div className="wl-list">
              {recent.map((item) => (
                <TransactionRow key={String(item.id)} item={item} trend={trendFor(item)} />
              ))}
            </div>
          )}
        </div>

        <div className="wl-card wl-account" aria-labelledby="wl-account-title">
          <h2 id="wl-account-title" className="wl-card__title">Your Deedyte account</h2>
          <p className="wl-muted">Transfer to this account to top up your wallet.</p>
          <dl className="wl-kv">
            <div><dt>Bank</dt><dd>{wallet?.bank_name || "Not available yet"}</dd></div>
            <div><dt>Account name</dt><dd>{wallet?.account_name || "Not available yet"}</dd></div>
            <div>
              <dt>Account number</dt>
              <dd>
                {wallet?.account_number || "Not available yet"}
                {wallet?.account_number ? (
                  <button
                    type="button"
                    className="wl-copy"
                    onClick={() => copy(wallet.account_number, "acct")}
                    aria-label="Copy account number"
                  >
                    {copied === "acct" ? <IoCheckmark size={16} /> : <IoCopyOutline size={16} />}
                  </button>
                ) : null}
              </dd>
            </div>
          </dl>
          <p className="wl-muted wl-muted--tight">
            Available now: <strong className="wl-strong">{formatNairaValue(balance)}</strong>
          </p>
        </div>
      </div>
    </div>
  );
}
