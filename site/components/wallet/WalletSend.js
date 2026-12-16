"use client";

/**
 * Wallet Send (same flow as the app's `WalletSend`): look up the recipient by
 * wallet address, enter an amount + remark, confirm, enter the wallet PIN.
 *
 * @module components/wallet/WalletSend
 */

import { useRef, useState } from "react";
import { fetchWalletRecipient, formatNairaValue, sendWalletMoney } from "../../lib/wallet";
import { useWallet } from "./WalletContext";
import {
  ConfirmSheet,
  Field,
  PageHead,
  PinModals,
  ProcessingOverlay,
  ResultDialog,
} from "./WalletParts";
import { useRouter } from "next/navigation";

export default function WalletSend() {
  const { role, base, balance, hasPin, refresh } = useWallet();
  const router = useRouter();
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [remark, setRemark] = useState("");
  const [profile, setProfile] = useState(null);
  const [lookupError, setLookupError] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [missingPin, setMissingPin] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState(null);
  const lastLookup = useRef("");

  const lookup = async (address) => {
    const next = String(address ?? "").trim();
    if (next && next === lastLookup.current) return;
    lastLookup.current = next;
    setProfile(null);
    if (!next) {
      setLookupError("");
      return;
    }
    setLookingUp(true);
    setLookupError("");
    try {
      setProfile(await fetchWalletRecipient(role, next));
    } catch (error) {
      setProfile(null);
      setLookupError(error instanceof Error ? error.message : String(error));
    } finally {
      setLookingUp(false);
    }
  };

  const name = [profile?.fname, profile?.lname].filter(Boolean).join(" ").trim();
  const amountValue = Number(amount);
  const overBalance = Number.isFinite(amountValue) && amountValue > balance;
  const canSend = Boolean(profile) && amountValue > 0 && amountValue <= balance;

  const onVerified = async (pin) => {
    setPinOpen(false);
    setProcessing(true);
    try {
      await sendWalletMoney(role, { address: recipient.trim(), amount: amountValue, remark, pin });
      setRecipient("");
      setAmount("");
      setRemark("");
      setProfile(null);
      setLookupError("");
      void refresh();
      setResult({ title: "Sent", message: `${formatNairaValue(amountValue)} has been sent.`, ok: true });
    } catch (error) {
      setResult({ title: "Send", message: error instanceof Error ? error.message : String(error), ok: false });
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="wl-stack wl-narrow">
      <PageHead title="Send" subtitle={`Available ${formatNairaValue(balance)}`} />

      <form
        className="wl-card"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) setConfirming(true);
        }}
      >
        <Field label="Recipient address" htmlFor="wl-send-to" error={lookupError}>
          <input
            id="wl-send-to"
            className="wl-input"
            value={recipient}
            onChange={(event) => {
              setRecipient(event.target.value);
              lastLookup.current = "";
              setProfile(null);
              setLookupError("");
            }}
            onBlur={() => void lookup(recipient)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void lookup(recipient);
              }
            }}
            placeholder="Wallet address"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          {lookingUp ? <span className="wl-spinner wl-spinner--sm wl-spinner--inline" aria-label="Looking up" /> : null}
        </Field>

        {profile ? (
          <div className="wl-profile">
            <strong>{name || "Wallet user"}</strong>
            <small>Phone {profile.phone || profile.address}</small>
          </div>
        ) : null}

        <Field
          label="Amount"
          htmlFor="wl-send-amount"
          error={overBalance ? "Amount cannot be more than your available balance." : ""}
        >
          <input
            id="wl-send-amount"
            className="wl-input wl-input--big"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))}
            inputMode="decimal"
            placeholder="0.00"
          />
        </Field>

        <Field label="Remark" htmlFor="wl-send-remark">
          <textarea
            id="wl-send-remark"
            className="wl-input wl-input--area"
            value={remark}
            onChange={(event) => setRemark(event.target.value)}
            placeholder="Add a note"
            rows={3}
          />
        </Field>

        <button type="submit" className="wl-btn" disabled={!canSend}>
          Send
        </button>
      </form>

      <ConfirmSheet
        open={confirming}
        amount={amountValue}
        balance={balance}
        bank={profile?.bank_name}
        accountNumber={profile?.account_number}
        accountName={profile?.account_name || name}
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
      <ProcessingOverlay open={processing} label="Sending…" />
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
