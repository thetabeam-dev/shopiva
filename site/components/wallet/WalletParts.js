"use client";

/**
 * Wallet shared UI
 *
 * Small building blocks reused by every wallet screen: page head, copy hook,
 * row sparkline, transaction row and the modals (confirm sheet,
 * PIN prompts, processing overlay).
 *
 * @module components/wallet/WalletParts
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  IoAdd,
  IoArrowBack,
  IoArrowDown,
  IoArrowUp,
  IoClose,
  IoRemove,
  IoSwapHorizontal,
  IoCartOutline,
} from "react-icons/io5";
import {
  describeTransaction,
  formatKobo,
  formatNairaValue,
  formatWhen,
  verifyWalletPin,
} from "../../lib/wallet";
import { useWallet } from "./WalletContext";

// ============================================================================
// PAGE HEAD
// ============================================================================

/**
 * @param {Object} props
 * @param {string} props.title
 * @param {string} [props.subtitle]
 * @param {string} [props.backHref] - Wallet-relative path (`""` = wallet home)
 * @param {string} [props.backLabel]
 */
export function PageHead({ title, subtitle, backHref = "", backLabel = "Wallet" }) {
  const { base } = useWallet();
  return (
    <div className="wl-head">
      <Link href={`${base}${backHref}`} className="wl-back" aria-label={`Back to ${backLabel}`}>
        <IoArrowBack size={18} />
        <span>{backLabel}</span>
      </Link>
      <h1 className="wl-head__title">{title}</h1>
      {subtitle ? <p className="wl-head__sub">{subtitle}</p> : null}
    </div>
  );
}

// ============================================================================
// COPY
// ============================================================================

/** @returns {{ copied: string, copy: (text: string, key?: string) => void }} */
export function useCopy() {
  const [copied, setCopied] = useState("");
  const timer = useRef(null);

  const copy = useCallback((text, key = "value") => {
    const value = String(text ?? "").trim();
    if (!value) return;
    const done = () => {
      setCopied(key);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(""), 1600);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).then(done).catch(() => {});
    } else {
      const area = document.createElement("textarea");
      area.value = value;
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
        done();
      } catch {
        /* ignore */
      }
      document.body.removeChild(area);
    }
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { copied, copy };
}

// ============================================================================
// TREND LINES
// ============================================================================

/**
 * Tiny trend line for the transaction rows.
 * @param {Object} props
 * @param {number[]} props.values
 * @param {boolean} props.up
 */
export function Sparkline({ values, up }) {
  if (!values || values.length < 2) return <span className="wl-spark" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 96;
  const h = 34;
  const d = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = max === min ? h / 2 : 3 + (1 - (v - min) / span) * (h - 6);
      return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="wl-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={d} className={up ? "wl-spark__up" : "wl-spark__down"} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ============================================================================
// TRANSACTION ROW
// ============================================================================

const TX_ICON = {
  topup: IoAdd,
  receive: IoArrowDown,
  send: IoArrowUp,
  withdraw: IoRemove,
  payment: IoCartOutline,
  other: IoSwapHorizontal,
};

/**
 * @param {Object} props
 * @param {Record<string, any>} props.item - Transaction enriched by `buildWalletInsights`
 * @param {number[]} [props.trend] - Balance values around this transaction
 */
export function TransactionRow({ item, trend }) {
  const view = describeTransaction(item?.type);
  const Icon = TX_ICON[view.kind] || IoSwapHorizontal;
  const note = String(item?.description ?? "").trim();
  const status = String(item?.status ?? "").toLowerCase();
  const pending = status && status !== "success";

  return (
    <div className="wl-tx">
      <span className={`wl-tx__icon ${view.credit ? "is-credit" : "is-debit"}`}>
        <Icon size={20} />
      </span>
      <div className="wl-tx__text">
        <strong>{view.title}</strong>
        <small>
          {formatWhen(item?.created_at)}
          {note ? ` • ${note}` : ""}
        </small>
      </div>
      <Sparkline values={trend} up={view.credit} />
      <div className="wl-tx__amount">
        <strong className={view.credit ? "is-credit" : "is-debit"}>
          {view.credit ? "+" : "-"}
          {formatKobo(item?.amount_kobo)}
        </strong>
        <small>
          {pending ? <em className="wl-tx__status">{status}</em> : null}
          {item?.balanceAfterKobo != null ? `Bal ${formatKobo(item.balanceAfterKobo)}` : ""}
        </small>
      </div>
    </div>
  );
}

// ============================================================================
// MODALS
// ============================================================================

/** Renders children in a body portal (escapes the layouts' stacking contexts) */
export function ModalPortal({ children }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}

/**
 * @param {Object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {boolean} [props.sheet] - Bottom sheet on small screens
 * @param {React.ReactNode} props.children
 * @param {string} [props.label]
 */
export function Modal({ open, onClose, sheet = false, children, label }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <ModalPortal>
      <div className={`wl-modal${sheet ? " wl-modal--sheet" : ""}`} role="dialog" aria-modal="true" aria-label={label}>
        <div className="wl-modal__backdrop" onClick={onClose} />
        <div className="wl-modal__card">{children}</div>
      </div>
    </ModalPortal>
  );
}

/**
 * Pay confirmation (same rows as the app's `WalletConfirmSheet`)
 */
export function ConfirmSheet({ open, onClose, onConfirm, amount, balance, bank, accountNumber, accountName }) {
  return (
    <Modal open={open} onClose={onClose} sheet label="Confirm payment">
      <button type="button" className="wl-modal__close" onClick={onClose} aria-label="Close">
        <IoClose size={22} />
      </button>
      <p className="wl-confirm__total">{formatNairaValue(amount)}</p>
      <div className="wl-confirm__rows">
        <div><span>Bank</span><strong>{bank || "Not available yet"}</strong></div>
        <div><span>Account Number</span><strong>{accountNumber || "Not available yet"}</strong></div>
        <div><span>Name</span><strong>{accountName || "Not available yet"}</strong></div>
        <div><span>Amount</span><strong>{formatNairaValue(amount)}</strong></div>
      </div>
      <p className="wl-confirm__balance">Available Balance ({formatNairaValue(balance)})</p>
      <button type="button" className="wl-btn wl-btn--pill" onClick={onConfirm}>
        Pay
      </button>
    </Modal>
  );
}

/**
 * PIN prompt + "create a PIN first" prompt (the app's `WalletPinModals`)
 */
export function PinModals({ hasPin, pinVisible, missingVisible, onClosePin, onCloseMissing, onVerified }) {
  const { role, base } = useWallet();
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const closePin = () => {
    setPin("");
    setError("");
    onClosePin();
  };

  const submit = async (event) => {
    event?.preventDefault();
    if (pin.length !== 4) {
      setError("Enter your 4-digit PIN.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await verifyWalletPin(role, pin);
      const entered = pin;
      setPin("");
      await onVerified(entered);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal open={missingVisible} onClose={onCloseMissing} label="Create a wallet PIN">
        <h3 className="wl-modal__title">Create a wallet PIN</h3>
        <p className="wl-modal__body">
          This wallet has no PIN yet. Create a 4-digit PIN before you can send or withdraw.
        </p>
        <button
          type="button"
          className="wl-btn"
          onClick={() => {
            onCloseMissing();
            router.push(`${base}/pin`);
          }}
        >
          Create PIN
        </button>
        <button type="button" className="wl-link-btn" onClick={onCloseMissing}>
          Not now
        </button>
      </Modal>

      <Modal open={pinVisible} onClose={closePin} label="Wallet PIN">
        <form onSubmit={submit}>
          <h3 className="wl-modal__title">Wallet PIN</h3>
          <p className="wl-modal__body">Enter your 4-digit PIN to confirm this payment.</p>
          <input
            className="wl-input wl-input--pin"
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/\D/g, "").slice(0, 4));
              setError("");
            }}
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            placeholder="••••"
            disabled={!hasPin}
            autoFocus
            aria-label="Wallet PIN"
          />
          {error ? <p className="wl-error">{error}</p> : null}
          <button type="submit" className="wl-btn" disabled={busy || pin.length !== 4}>
            {busy ? "Checking…" : "Confirm"}
          </button>
          <button type="button" className="wl-link-btn" onClick={closePin}>
            Cancel
          </button>
        </form>
      </Modal>
    </>
  );
}

/** Blocking overlay while a send/withdraw request runs */
export function ProcessingOverlay({ open, label = "Processing…" }) {
  if (!open) return null;
  return (
    <ModalPortal>
      <div className="wl-modal wl-modal--center" role="alert" aria-live="assertive">
        <div className="wl-modal__backdrop" />
        <div className="wl-modal__card wl-modal__card--busy">
          <span className="wl-spinner" />
          <strong>{label}</strong>
        </div>
      </div>
    </ModalPortal>
  );
}

/**
 * Success / info dialog (replaces the app's `Alert.alert`)
 */
export function ResultDialog({ open, title, message, onClose, actionLabel = "OK" }) {
  return (
    <Modal open={open} onClose={onClose} label={title}>
      <h3 className="wl-modal__title">{title}</h3>
      <p className="wl-modal__body">{message}</p>
      <button type="button" className="wl-btn" onClick={onClose}>
        {actionLabel}
      </button>
    </Modal>
  );
}

// ============================================================================
// FORM BITS
// ============================================================================

/** Digits-only helper used by PIN inputs */
export function digitsOnly(value, max) {
  return String(value ?? "").replace(/\D/g, "").slice(0, max);
}

/** Wallet field: label + control */
export function Field({ label, hint, error, children, htmlFor }) {
  return (
    <div className="wl-field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <p className="wl-hint">{hint}</p> : null}
      {error ? <p className="wl-error">{error}</p> : null}
    </div>
  );
}
