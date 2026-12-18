"use client";

import React, { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import "../../styles/xxl.css";
import logo_img from "../../../images/Deedyte.png";

export default function ActivateAccountClient() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState({ type: "", text: "" });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) setMessage({ type: "error", text: "This activation link is invalid or has expired." });
  }, [token]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage({ type: "", text: "" });
    if (!token) return;
    if (password.length < 8) {
      setMessage({ type: "error", text: "Password must be at least 8 characters." });
      return;
    }
    if (password !== confirmPassword) {
      setMessage({ type: "error", text: "Passwords do not match." });
      return;
    }
    setSubmitting(true);
    try {
      const base = String(process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
      const response = await fetch(`${base}/user/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await response.json();
      if (data.success) {
        setMessage({ type: "success", text: "Account activated. You can now log in." });
        setTimeout(() => {
          window.location.href = "/auth/login";
        }, 1500);
        return;
      }
      setMessage({ type: "error", text: data.error || "Could not activate this account." });
    } catch {
      setMessage({ type: "error", text: "Could not activate this account." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="enetrepreneur-signup-form">
      <div className="form-cnt">
        <section style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <Link href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
            <Image src={logo_img} style={{ height: "40px", width: "40px", borderRadius: "7px" }} alt="Deedyte" />
          </Link>
          <h2 style={{ margin: "16px 0 8px", fontSize: "1.25rem", color: "#333" }}>Activate your account</h2>
          <p style={{ margin: "0 0 16px", fontSize: "14px", color: "#666" }}>Choose a password to finish setting up your DeeDyte account.</p>
        </section>
        <form onSubmit={handleSubmit}>
          <div className="input-cnt" style={{ display: "flex", flexDirection: "column" }}>
            <label htmlFor="activate-password">Password</label>
            <input
              id="activate-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              disabled={submitting || !token}
            />
          </div>
          <div className="input-cnt" style={{ display: "flex", flexDirection: "column" }}>
            <label htmlFor="activate-confirm">Confirm password</label>
            <input
              id="activate-confirm"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              disabled={submitting || !token}
            />
          </div>
          {message.text && (
            <p role="alert" style={{ margin: "8px 0", fontSize: "14px", color: message.type === "error" ? "#c00" : "#00926e" }}>
              {message.text}
            </p>
          )}
          <div className="input-cnt">
            <button type="submit" disabled={submitting || !token} style={{ borderRadius: "7px", background: "#00926e" }}>
              {submitting ? "Activating…" : "Activate account"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
