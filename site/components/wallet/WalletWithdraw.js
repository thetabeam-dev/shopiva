"use client";

/**
 * Wallet Withdraw (same flow as the app's `WalletWithdraw`): amount (with "All"),
 * the saved payout account (or a prompt to set one up), confirm, wallet PIN.
 *
 * @module components/wallet/WalletWithdraw
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchPayoutAccount, formatNairaValue, withdrawWalletMoney } from "../../lib/wallet";
import { useWallet } from "./WalletContext";
import {
  ConfirmSheet,
  Field,
  PageHead,
  PinModals,
  ProcessingOverlay,
  ResultDialog,
} from "./WalletParts";

function field(row, snake, camel) {
  if (!row) return "";
  const value = row[snake] != null ? row[snake] : row[camel];
  return value != null ? String(value) : "";
}

export default function WalletWithdraw() {
  const { role, base, user, balance, hasPin, refresh } = useWallet();
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [payout, setPayout] = useState(null);
  const [payoutLoading, setPayoutLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [missingPin, setMissingPin] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState(null);

  const userId = user?.id;

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    setPayoutLoading(true);
    fetchPayoutAccount(role, userId)
      .then((row) => !cancelled && setPayout(row))
      .catch(() => !cancelled && setPayout(null))
      .finally(() => !cancelled && setPayoutLoading(false));
    return () => {
      cancelled = true;
    };
  }, [role, userId]);

  const bank = field(payout, "bank_name", "bankName");
  const accountNumber = field(payout, "account_number", "accountNumber");
  const accountName = field(payout, "account_name", "accountName");
  const hasPayout = Boolean(bank && accountNumber && accountName);

  const amountValue = Number(amount);
  const overBalance = Number.isFinite(amountValue) && amountValue > balance;
  const canWithdraw = hasPayout && amountValue > 0 && amountValue <= balance && !payoutLoading;

  const onAmountChange = (text) => {
    const cleaned = text.replace(/[^\d.]/g, "");
    const parts = cleaned.split(".");
    setAmount(parts.length > 1 ? `${parts[0]}.${parts.slice(1).join("").slice(0, 2)}` : parts[0]);
  };

  const onVerified = async (pin) => {
    setPinOpen(false);
    setProcessing(true);
    try {
      await withdrawWalletMoney(role, { amount: amountValue, pin, bank, accountNumber, accountName });
      setAmount("");
      void refresh();
      setResult({ title: "Withdraw", message: "The withdrawal was recorded.", ok: true });
    } catch (error) {
      setResult({ title: "Withdraw", message: error instanceof Error ? error.message : String(error), ok: false });
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="wl-stack wl-narrow">
      <PageHead title="Withdraw" subtitle="Move money from your wallet to your bank account." />

      <form
        className="wl-card"
        onSubmit={(event) => {
          event.preventDefault();
          if (canWithdraw) setConfirming(true);
        }}
      >
        <Field
          label="Amount"
          htmlFor="wl-withdraw-amount"
          error={overBalance ? "Amount cannot be more than your available balance." : ""}
        >
          <input
            id="wl-withdraw-amount"
            className="wl-input wl-input--big"
            value={amount}
            onChange={(event) => onAmountChange(event.target.value)}
            inputMode="decimal"
            placeholder="0.00"
          />
        </Field>
        <div className="wl-amount-row">
          <button type="button" className="wl-chip is-active" onClick={() => setAmount(balance.toFixed(2))}>
            All
          </button>
          <span className="wl-muted">Available {formatNairaValue(balance)}</span>
        </div>

        <p className="wl-label">Payout account</p>
        {payoutLoading ? (
          <span className="wl-spinner wl-spinner--sm" aria-label="Loading payout account" />
        ) : hasPayout ? (
          <div className="wl-inset">
            <dl className="wl-kv">
              <div><dt>Bank</dt><dd>{bank}</dd></div>
              <div><dt>Account number</dt><dd>{accountNumber}</dd></div>
              <div><dt>Account name</dt><dd>{accountName}</dd></div>
            </dl>
            <Link href={`${base}/payout`} className="wl-btn wl-btn--ghost">
              Change payout account
            </Link>
          </div>
        ) : (
          <div className="wl-inset">
            <p className="wl-modal__body">Add a payout account before you can withdraw.</p>
            <Link href={`${base}/payout`} className="wl-btn wl-btn--ghost">
              Set up payout account
            </Link>
          </div>
        )}

        <button type="submit" className="wl-btn" disabled={!canWithdraw}>
          Withdraw
        </button>
      </form>

      <ConfirmSheet
        open={confirming}
        amount={amountValue}
        balance={balance}
        bank={bank}
        accountNumber={accountNumber}
        accountName={accountName}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          if (hasPin) setPinOpen(true);
          else setMissingPin(true);
        }}
      />
      <PinModals
        hasPin={hasPin}
        pinVisible={pinOpen}
        missingVisible={missingPin}
        onClosePin={() => setPinOpen(false)}
        onCloseMissing={() => setMissingPin(false)}
        onVerified={onVerified}
      />
      <ProcessingOverlay open={processing} label="Withdrawing…" />
      <ResultDialog
        open={Boolean(result)}
        title={result?.title}
        message={result?.message}
        onClose={() => {
          const ok = result?.ok;
          setResult(null);
          if (ok) router.push(base);
        }}
      />
    </div>
  );
}
