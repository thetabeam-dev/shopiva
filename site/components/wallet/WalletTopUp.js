"use client";

/**
 * Wallet Top up (same flow as the app's `WalletTopUp`): optional amount with
 * quick picks, the user's dedicated Deedyte account with copy buttons, and an
 * "I've sent the money" confirmation. Balance updates when Paystack confirms.
 *
 * @module components/wallet/WalletTopUp
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IoCheckmark, IoCopyOutline } from "react-icons/io5";
import { useWallet } from "./WalletContext";
import { Field, PageHead, useCopy } from "./WalletParts";

const QUICK = [500, 1000, 2000, 5000, 10000, 20000];
const MISSING = "Not available yet";

export default function WalletTopUp() {
  const { base, wallet } = useWallet();
  const router = useRouter();
  const { copied, copy } = useCopy();
  const [amount, setAmount] = useState("");

  const bank = String(wallet?.bank_name ?? "").trim() || MISSING;
  const accountName = String(wallet?.account_name ?? "").trim() || MISSING;
  const accountNumber = String(wallet?.account_number ?? "").trim() || MISSING;
  const rows = [
    ["Bank", bank],
    ["Account name", accountName],
    ["Account number", accountNumber],
  ];

  const copyValue = (value, key) => {
    if (value === MISSING) return;
    copy(value, key);
  };

  return (
    <div className="wl-stack wl-narrow">
      <PageHead title="Top up" subtitle="Transfer from any bank app to your Deedyte account." />

      <div className="wl-card">
        <Field
          label="Amount (optional)"
          htmlFor="wl-topup-amount"
          hint="Optional — any amount you send is credited automatically."
        >
          <input
            id="wl-topup-amount"
            className="wl-input wl-input--big"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))}
            inputMode="decimal"
            placeholder="0"
          />
        </Field>

        <p className="wl-label">Quick select</p>
        <div className="wl-chips">
          {QUICK.map((value) => (
            <button
              key={value}
              type="button"
              className={`wl-chip${Number(amount) === value ? " is-active" : ""}`}
              onClick={() => setAmount(String(value))}
            >
              ₦{value.toLocaleString("en-NG")}
            </button>
          ))}
        </div>
      </div>

      <div className="wl-card">
        <div className="wl-card__bar">
          <h2 className="wl-card__title">Your Deedyte account</h2>
          <button
            type="button"
            className="wl-text-btn"
            onClick={() =>
              copyValue(`Bank: ${bank}\nAccount name: ${accountName}\nAccount number: ${accountNumber}`, "all")
            }
          >
            {copied === "all" ? "Copied" : "Copy all"}
          </button>
        </div>
        <p className="wl-muted">Transfer any amount here — it lands in your wallet automatically.</p>

        <div className="wl-rows">
          {rows.map(([label, value]) => (
            <div key={label} className="wl-row">
              <div>
                <span className="wl-muted">{label}</span>
                <strong>{value}</strong>
              </div>
              <button
                type="button"
                className="wl-copy"
                onClick={() => copyValue(value, label)}
                aria-label={`Copy ${label}`}
                disabled={value === MISSING}
              >
                {copied === label ? <IoCheckmark size={18} /> : <IoCopyOutline size={18} />}
              </button>
            </div>
          ))}
        </div>
      </div>

      <button type="button" className="wl-btn" onClick={() => router.push(base)}>
        I&apos;ve sent the money
      </button>
      <p className="wl-footnote">
        Or wait — your balance updates automatically when Paystack confirms the transfer.
      </p>
    </div>
  );
}
