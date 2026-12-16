"use client";

/**
 * Wallet Settings + PIN screens (same flows as the app's `WalletSettings`,
 * `WalletPin`, `WalletPinChange`, `WalletPinRecovery` and `WalletPinReset`).
 *
 * @module components/wallet/WalletSettings
 */

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  IoCardOutline,
  IoChevronForward,
  IoKeypadOutline,
  IoLockClosedOutline,
  IoMailOutline,
} from "react-icons/io5";
import {
  changeWalletPin,
  createWalletPin,
  requestWalletPinReset,
  resetWalletPin,
  verifyWalletPinReset,
} from "../../lib/wallet";
import { useWallet } from "./WalletContext";
import { Field, PageHead, ResultDialog, digitsOnly } from "./WalletParts";

// ============================================================================
// SETTINGS MENU
// ============================================================================

function SettingsRow({ href, Icon, title, hint, disabled }) {
  const body = (
    <>
      <span className="wl-settings__icon"><Icon size={22} /></span>
      <span className="wl-settings__text">
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
      <IoChevronForward size={18} />
    </>
  );
  if (disabled) return <div className="wl-settings__row is-disabled" aria-disabled="true">{body}</div>;
  return <Link href={href} className="wl-settings__row">{body}</Link>;
}

export function WalletSettings() {
  const { base, hasPin } = useWallet();
  return (
    <div className="wl-stack wl-narrow">
      <PageHead title="Wallet settings" subtitle="Manage your wallet PIN and payout account." />
      <div className="wl-card wl-card--flush">
        <SettingsRow
          href={`${base}/pin`}
          Icon={IoKeypadOutline}
          title="Create new PIN"
          hint={hasPin ? "This wallet already has a PIN." : "Set a 4-digit PIN for sends and withdrawals."}
          disabled={hasPin}
        />
        <SettingsRow
          href={`${base}/pin/recovery`}
          Icon={IoMailOutline}
          title="PIN recovery"
          hint="Confirm your email, then use the PIN we send to choose a new wallet PIN."
        />
        <SettingsRow
          href={`${base}/payout`}
          Icon={IoCardOutline}
          title="Payout setup"
          hint="Add the bank account used for payouts."
        />
        <SettingsRow
          href={`${base}/pin/change`}
          Icon={IoLockClosedOutline}
          title="Change PIN"
          hint={
            hasPin
              ? "Enter the current PIN, then choose a new 4-digit PIN."
              : "Create a PIN before you can change it."
          }
          disabled={!hasPin}
        />
      </div>
    </div>
  );
}

// ============================================================================
// PIN INPUT
// ============================================================================

function PinInput({ id, value, onChange, placeholder = "4 digits", max = 4, secret = true }) {
  return (
    <input
      id={id}
      className="wl-input wl-input--pin-field"
      value={value}
      onChange={(event) => onChange(digitsOnly(event.target.value, max))}
      type={secret ? "password" : "text"}
      inputMode="numeric"
      autoComplete="off"
      maxLength={max}
      placeholder={placeholder}
    />
  );
}

/** Shared "result → maybe navigate" state */
function useResult(onDone) {
  const [result, setResult] = useState(null);
  const dialog = (
    <ResultDialog
      open={Boolean(result)}
      title={result?.title}
      message={result?.message}
      onClose={() => {
        const ok = result?.ok;
        setResult(null);
        if (ok) onDone();
      }}
    />
  );
  return [setResult, dialog];
}

// ============================================================================
// CREATE PIN
// ============================================================================

export function WalletPinCreate() {
  const { role, base, refresh } = useWallet();
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [setResult, dialog] = useResult(() => router.push(`${base}/settings`));

  const onCreate = async (event) => {
    event.preventDefault();
    if (pin.length !== 4 || confirm.length !== 4) {
      setResult({ title: "Wallet PIN", message: "Enter a 4-digit PIN and confirm it." });
      return;
    }
    if (pin !== confirm) {
      setResult({ title: "Wallet PIN", message: "PIN and confirmation do not match." });
      return;
    }
    setBusy(true);
    try {
      await createWalletPin(role, pin, confirm);
      setPin("");
      setConfirm("");
      void refresh();
      setResult({ title: "Wallet PIN", message: "Your wallet PIN is ready.", ok: true });
    } catch (error) {
      setResult({ title: "Wallet PIN", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wl-stack wl-narrow">
      <PageHead
        title="Create PIN"
        subtitle="Create a 4-digit PIN. You will enter it to confirm sends and withdrawals."
        backHref="/settings"
        backLabel="Settings"
      />
      <form className="wl-card" onSubmit={onCreate}>
        <Field label="PIN" htmlFor="wl-pin"><PinInput id="wl-pin" value={pin} onChange={setPin} /></Field>
        <Field label="Confirm PIN" htmlFor="wl-pin-confirm">
          <PinInput id="wl-pin-confirm" value={confirm} onChange={setConfirm} placeholder="Repeat 4 digits" />
        </Field>
        <button type="submit" className="wl-btn" disabled={busy}>{busy ? "Saving…" : "Create PIN"}</button>
      </form>
      {dialog}
    </div>
  );
}

// ============================================================================
// CHANGE PIN
// ============================================================================

export function WalletPinChange() {
  const { role, base } = useWallet();
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [setResult, dialog] = useResult(() => router.push(`${base}/settings`));

  const onSave = async (event) => {
    event.preventDefault();
    if (current.length !== 4 || pin.length !== 4 || confirm.length !== 4) {
      setResult({ title: "Change PIN", message: "Each PIN must be 4 digits." });
      return;
    }
    if (pin !== confirm) {
      setResult({ title: "Change PIN", message: "New PIN and confirmation do not match." });
      return;
    }
    setBusy(true);
    try {
      await changeWalletPin(role, current, pin, confirm);
      setResult({ title: "Change PIN", message: "Your wallet PIN was updated.", ok: true });
    } catch (error) {
      setResult({ title: "Change PIN", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wl-stack wl-narrow">
      <PageHead
        title="Change PIN"
        subtitle="Enter the current PIN, then choose a new 4-digit PIN."
        backHref="/settings"
        backLabel="Settings"
      />
      <form className="wl-card" onSubmit={onSave}>
        <Field label="Current PIN" htmlFor="wl-pin-current"><PinInput id="wl-pin-current" value={current} onChange={setCurrent} /></Field>
        <Field label="New PIN" htmlFor="wl-pin-new"><PinInput id="wl-pin-new" value={pin} onChange={setPin} /></Field>
        <Field label="Confirm new PIN" htmlFor="wl-pin-new-confirm">
          <PinInput id="wl-pin-new-confirm" value={confirm} onChange={setConfirm} placeholder="Repeat 4 digits" />
        </Field>
        <button type="submit" className="wl-btn" disabled={busy}>{busy ? "Saving…" : "Save PIN"}</button>
      </form>
      {dialog}
    </div>
  );
}

// ============================================================================
// PIN RECOVERY (email → emailed code → new PIN)
// ============================================================================

export function WalletPinRecovery() {
  const { role, base, user } = useWallet();
  const router = useRouter();
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [setResult, dialog] = useResult(() => router.push(`${base}/settings`));

  const emailValue = (email || user?.email || "").trim();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue);

  const run = async (task) => {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onEmail = (event) => {
    event.preventDefault();
    if (!validEmail) {
      setError("Enter the email on your Deedyte account.");
      return;
    }
    void run(async () => {
      await requestWalletPinReset(role, emailValue);
      setStep("code");
    });
  };

  const onCode = (event) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit PIN from your email.");
      return;
    }
    void run(async () => {
      const data = await verifyWalletPinReset(role, code);
      const token = data?.resetToken ? String(data.resetToken) : "";
      if (!token) throw new Error("Could not confirm that PIN.");
      setResetToken(token);
      setStep("pin");
    });
  };

  const onSave = (event) => {
    event.preventDefault();
    if (pin.length !== 4 || confirm.length !== 4) {
      setError("Enter a 4-digit PIN and confirm it.");
      return;
    }
    if (pin !== confirm) {
      setError("PIN and confirmation do not match.");
      return;
    }
    void run(async () => {
      await resetWalletPin(role, resetToken, pin, confirm);
      setResult({ title: "Wallet PIN", message: "Your wallet PIN was updated.", ok: true });
    });
  };

  return (
    <div className="wl-stack wl-narrow">
      <PageHead
        title={step === "pin" ? "New wallet PIN" : "Reset wallet PIN"}
        subtitle={
          step === "email"
            ? "Enter the email on your account. If it matches, we will send a PIN to that inbox."
            : step === "code"
              ? `A PIN was sent to ${emailValue || "your email"}. Confirm it to continue.`
              : "Choose a new 4-digit PIN for this wallet."
        }
        backHref="/settings"
        backLabel="Settings"
      />

      {step === "email" ? (
        <form className="wl-card" onSubmit={onEmail}>
          <Field label="Email" htmlFor="wl-recover-email" error={error}>
            <input
              id="wl-recover-email"
              className="wl-input"
              type="email"
              value={email || user?.email || ""}
              onChange={(event) => {
                setEmail(event.target.value);
                setError("");
              }}
              placeholder="Email"
              autoCapitalize="none"
              disabled={busy}
            />
          </Field>
          <button type="submit" className="wl-btn" disabled={!validEmail || busy}>
            {busy ? "Sending…" : "Confirm email"}
          </button>
        </form>
      ) : null}

      {step === "code" ? (
        <form className="wl-card" onSubmit={onCode}>
          <Field label="Enter PIN" htmlFor="wl-recover-code" hint={`Check ${emailValue || "your email"} for the 6-digit PIN.`} error={error}>
            <PinInput id="wl-recover-code" value={code} onChange={(value) => { setCode(value); setError(""); }} max={6} placeholder="000000" secret={false} />
          </Field>
          <button type="submit" className="wl-btn" disabled={busy}>{busy ? "Verifying…" : "Verify PIN"}</button>
        </form>
      ) : null}

      {step === "pin" ? (
        <form className="wl-card" onSubmit={onSave}>
          <Field label="New PIN" htmlFor="wl-recover-pin"><PinInput id="wl-recover-pin" value={pin} onChange={setPin} /></Field>
          <Field label="Confirm PIN" htmlFor="wl-recover-confirm" error={error}>
            <PinInput id="wl-recover-confirm" value={confirm} onChange={setConfirm} placeholder="Repeat 4 digits" />
          </Field>
          <button type="submit" className="wl-btn" disabled={busy}>{busy ? "Saving…" : "Reset PIN"}</button>
        </form>
      ) : null}
      {dialog}
    </div>
  );
}
