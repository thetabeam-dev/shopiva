"use client";

/**
 * Wallet Payout setup (same flow as the app's `SettingsPayoutScreen`): shows
 * the bank account used for withdrawals and lets the user add, edit (verify
 * with Paystack) or delete it.
 *
 * @module components/wallet/WalletPayout
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { IoAddCircleOutline, IoClose } from "react-icons/io5";
import {
  deletePayoutAccount,
  fetchPayoutAccount,
  fetchPayoutBanks,
  savePayoutAccount,
  verifyPayoutAccount,
} from "../../lib/wallet";
import { useWallet } from "./WalletContext";
import { Field, Modal, PageHead, ResultDialog } from "./WalletParts";

function pick(row, snake, camel) {
  if (!row) return "";
  const value = row[snake] != null ? row[snake] : row[camel];
  return value != null ? String(value) : "";
}

export default function WalletPayout() {
  const { role, user } = useWallet();
  const userId = user?.id;

  const [payout, setPayout] = useState(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState("");
  const [notice, setNotice] = useState(null);

  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState("add");
  const [banks, setBanks] = useState([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [bankQuery, setBankQuery] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      setPayout(await fetchPayoutAccount(role, userId));
    } catch {
      setPayout(null);
    } finally {
      setLoading(false);
    }
  }, [role, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const bankOptions = useMemo(
    () =>
      banks
        .map((bank) => {
          const code = String(bank.code ?? bank.bank_code ?? "").trim();
          const name = String(bank.name ?? bank.bank_name ?? "").trim();
          return code && name ? { code, name } : null;
        })
        .filter(Boolean)
        .filter((bank) => bank.name.toLowerCase().includes(bankQuery.trim().toLowerCase()) || bank.code === bankCode),
    [banks, bankQuery, bankCode]
  );

  const openForm = async (nextMode) => {
    setBanner("");
    setFormError("");
    setMode(nextMode);
    setBankQuery("");
    setAccountNumber("");
    setBankCode(nextMode === "edit" ? pick(payout, "bank_code", "bankCode") : "");
    setAccountName(nextMode === "edit" ? pick(payout, "account_name", "accountName") : "");
    setFormOpen(true);
    setBanksLoading(true);
    try {
      setBanks(await fetchPayoutBanks(role, userId));
    } catch (error) {
      setBanks([]);
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setBanksLoading(false);
    }
  };

  const onVerify = async () => {
    const acct = accountNumber.replace(/\D/g, "");
    if (acct.length !== 10) return setFormError("Enter a valid 10-digit account number.");
    if (!bankCode) return setFormError("Select a bank first.");
    setVerifyBusy(true);
    setFormError("");
    try {
      const data = await verifyPayoutAccount(role, userId, acct, bankCode);
      const name = data?.account_name != null ? String(data.account_name) : "";
      if (name) setAccountName(name);
      else setFormError("Could not resolve account name. Enter it manually.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setVerifyBusy(false);
    }
  };

  const onSave = async (event) => {
    event.preventDefault();
    const acct = accountNumber.replace(/\D/g, "");
    if (acct.length !== 10) return setFormError("Enter a valid 10-digit account number.");
    if (!bankCode) return setFormError("Select a bank.");
    const name = accountName.trim();
    if (name.length < 2) return setFormError("Enter the account holder name (use Verify or type manually).");
    const bankName =
      banks.find((bank) => String(bank.code ?? "").trim() === bankCode)?.name ||
      (mode === "edit" ? pick(payout, "bank_name", "bankName") : "") ||
      name;
    setSaveBusy(true);
    setFormError("");
    try {
      await savePayoutAccount(
        role,
        userId,
        { bank_name: String(bankName), bank_code: bankCode, account_name: name, account_number: acct },
        mode
      );
      setFormOpen(false);
      await load();
      setNotice({ title: "Saved", message: mode === "add" ? "Payout account added." : "Payout account updated." });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaveBusy(false);
    }
  };

  const onDelete = async () => {
    setConfirmDelete(false);
    try {
      const data = await deletePayoutAccount(role, userId);
      setPayout(null);
      setBanner(typeof data?.message === "string" ? data.message : "Payout account deleted.");
    } catch (error) {
      setNotice({ title: "Delete failed", message: error instanceof Error ? error.message : String(error) });
    }
  };

  const last4 = pick(payout, "account_number", "accountNumber").replace(/\D/g, "");
  const cells = [
    ["Bank", pick(payout, "bank_name", "bankName") || "—"],
    ["Account name", pick(payout, "account_name", "accountName") || "—"],
    ["Account number", last4 ? `****${last4.slice(-4)}` : "—"],
    ["Status", pick(payout, "status", "status").toLowerCase() || "—"],
  ];

  return (
    <div className="wl-stack wl-narrow">
      <PageHead
        title="Payout setup"
        subtitle="Add the bank details used to settle your withdrawals."
        backHref="/settings"
        backLabel="Settings"
      />

      <div className="wl-card">
        <h2 className="wl-card__title">Payout account</h2>
        {banner ? <p className="wl-banner">{banner}</p> : null}
        {loading || !userId ? (
          <span className="wl-spinner wl-spinner--sm" aria-label="Loading payout account" />
        ) : !payout ? (
          <>
            <p className="wl-muted">
              You have not added any payout account yet. Add your bank details so withdrawals can be transferred to
              your account.
            </p>
            <button type="button" className="wl-btn wl-btn--ghost wl-btn--icon" onClick={() => void openForm("add")}>
              <IoAddCircleOutline size={20} /> Add payout details
            </button>
          </>
        ) : (
          <>
            <dl className="wl-kv wl-kv--grid">
              {cells.map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
            <div className="wl-btn-row">
              <button type="button" className="wl-btn wl-btn--ghost" onClick={() => void openForm("edit")}>Edit</button>
              <button type="button" className="wl-btn wl-btn--ghost" onClick={() => setConfirmDelete(true)}>Delete</button>
            </div>
          </>
        )}
      </div>

      <Modal open={formOpen} onClose={() => !saveBusy && setFormOpen(false)} sheet label="Payout details">
        <div className="wl-modal__head">
          <h3 className="wl-modal__title">{mode === "add" ? "Add payout details" : "Edit payout details"}</h3>
          <button type="button" className="wl-modal__close" onClick={() => !saveBusy && setFormOpen(false)} aria-label="Close">
            <IoClose size={22} />
          </button>
        </div>
        <p className="wl-modal__body">
          {mode === "edit"
            ? "Enter the full account number again to update with Paystack."
            : "Select your bank, enter your account number, then verify before saving."}
        </p>
        {banksLoading ? (
          <span className="wl-spinner" aria-label="Loading banks" />
        ) : (
          <form onSubmit={onSave}>
            <Field label="Bank" htmlFor="wl-bank-search">
              <input
                id="wl-bank-search"
                className="wl-input"
                value={bankQuery}
                onChange={(event) => setBankQuery(event.target.value)}
                placeholder="Search banks..."
              />
              <select
                className="wl-input wl-select"
                value={bankCode}
                onChange={(event) => setBankCode(event.target.value)}
                aria-label="Bank"
              >
                <option value="">Select bank</option>
                {bankOptions.map((bank) => (
                  <option key={bank.code} value={bank.code}>{bank.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Account number" htmlFor="wl-acct-number">
              <input
                id="wl-acct-number"
                className="wl-input"
                value={accountNumber}
                onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, "").slice(0, 10))}
                inputMode="numeric"
                placeholder="10 digits"
                maxLength={10}
              />
            </Field>
            <button type="button" className="wl-btn wl-btn--ghost" onClick={() => void onVerify()} disabled={verifyBusy}>
              {verifyBusy ? "Verifying…" : "Verify account"}
            </button>
            <Field label="Account name" htmlFor="wl-acct-name">
              <input
                id="wl-acct-name"
                className="wl-input"
                value={accountName}
                onChange={(event) => setAccountName(event.target.value)}
                placeholder="Account holder name"
              />
            </Field>
            {formError ? <p className="wl-error">{formError}</p> : null}
            <button type="submit" className="wl-btn" disabled={saveBusy}>{saveBusy ? "Saving…" : "Save"}</button>
          </form>
        )}
      </Modal>

      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} label="Delete payout account">
        <h3 className="wl-modal__title">Delete payout account</h3>
        <p className="wl-modal__body">Remove these bank details? You can add them again later.</p>
        <button type="button" className="wl-btn wl-btn--danger" onClick={() => void onDelete()}>Delete</button>
        <button type="button" className="wl-link-btn" onClick={() => setConfirmDelete(false)}>Cancel</button>
      </Modal>

      <ResultDialog open={Boolean(notice)} title={notice?.title} message={notice?.message} onClose={() => setNotice(null)} />
    </div>
  );
}
