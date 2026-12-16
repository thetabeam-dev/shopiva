/**
 * Contact page content for DeeDyte.
 *
 * Contact details (email, phone, links) beside a message form. The form posts to the
 * backend (`POST /contact`), which emails the DeeDyte inbox with the visitor as Reply-To.
 *
 * @module components/legal/ContactContent
 */

"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  IoCallOutline,
  IoCheckmarkCircle,
  IoMailOutline,
  IoShieldCheckmarkOutline,
  IoTimeOutline,
} from "react-icons/io5";
import {
  COMPANY_EMAIL,
  COMPANY_PHONE_DISPLAY,
  COMPANY_PHONE_TEL,
} from "../../lib/siteNavigation";
import { API_BACKEND } from "../../reusables/shopBackendAuth";
import "./contact.css";

// ============================================================================
// CONSTANTS
// ============================================================================

const MESSAGE_MAX = 5000;
const MESSAGE_MIN = 10;

const TOPICS = [
  { value: "general", label: "General inquiry" },
  { value: "order", label: "Order or payment issue" },
  { value: "account", label: "Account support" },
  { value: "vendor", label: "Vendor / shop support" },
  { value: "privacy", label: "Privacy request" },
  { value: "legal", label: "Legal" },
];

const EMPTY_FORM = { name: "", email: "", topic: "general", message: "", website: "" };

// ============================================================================
// COMPONENT
// ============================================================================

/** @returns {JSX.Element} */
export default function ContactContent() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [status, setStatus] = useState("idle"); // idle | sending | sent
  const [error, setError] = useState("");

  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  const onSubmit = async (event) => {
    event.preventDefault();
    if (status === "sending") return;

    const message = form.message.trim();
    if (message.length < MESSAGE_MIN) {
      setError(`Please write a little more (at least ${MESSAGE_MIN} characters).`);
      return;
    }
    setError("");
    setStatus("sending");
    try {
      const res = await fetch(`${API_BACKEND}/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, name: form.name.trim(), email: form.email.trim(), message }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data.error === "string" && data.error
            ? data.error
            : `We could not send your message. Please try again or email ${COMPANY_EMAIL}.`,
        );
        setStatus("idle");
        return;
      }
      setStatus("sent");
    } catch {
      setError(`We could not send your message. Please try again or email ${COMPANY_EMAIL}.`);
      setStatus("idle");
    }
  };

  const sendAnother = () => {
    setForm(EMPTY_FORM);
    setStatus("idle");
  };

  return (
    <div className="contact-wrap">
      <div className="contact-info">
        <h2 className="contact-info__title">We are here to help</h2>
        <p className="contact-info__lead">
          Questions about an order, your account, selling on DeeDyte or your privacy? Send us a
          message and the team will get back to you.
        </p>

        <a className="contact-card" href={`mailto:${COMPANY_EMAIL}`}>
          <span className="contact-card__icon">
            <IoMailOutline size={22} aria-hidden="true" />
          </span>
          <span className="contact-card__text">
            <span className="contact-card__label">Email</span>
            <span className="contact-card__value">{COMPANY_EMAIL}</span>
          </span>
        </a>

        <a className="contact-card" href={`tel:${COMPANY_PHONE_TEL}`}>
          <span className="contact-card__icon">
            <IoCallOutline size={22} aria-hidden="true" />
          </span>
          <span className="contact-card__text">
            <span className="contact-card__label">Phone</span>
            <span className="contact-card__value">{COMPANY_PHONE_DISPLAY}</span>
          </span>
        </a>

        <div className="contact-card contact-card--static">
          <span className="contact-card__icon">
            <IoTimeOutline size={22} aria-hidden="true" />
          </span>
          <span className="contact-card__text">
            <span className="contact-card__label">Response time</span>
            <span className="contact-card__value">We usually reply within one business day</span>
          </span>
        </div>

        <div className="contact-card contact-card--static">
          <span className="contact-card__icon">
            <IoShieldCheckmarkOutline size={22} aria-hidden="true" />
          </span>
          <span className="contact-card__text">
            <span className="contact-card__label">Privacy requests</span>
            <span className="contact-card__value">Choose &quot;Privacy request&quot; as the topic</span>
          </span>
        </div>

        <p className="contact-links">
          <Link href="/privacy-policy">Privacy Policy</Link>
          <Link href="/terms-of-use">Terms of Use</Link>
          <Link href="/legal">Legal hub</Link>
          <Link href="/#faqs">FAQs</Link>
        </p>
      </div>

      <div className="contact-formbox">
        {status === "sent" ? (
          <div className="contact-done" role="status">
            <IoCheckmarkCircle size={56} color="#00926e" aria-hidden="true" />
            <h2 className="contact-done__title">Message sent</h2>
            <p className="contact-done__text">
              Thanks, {form.name.trim() || "there"}. We received your message and will reply to{" "}
              <strong>{form.email.trim()}</strong>.
            </p>
            <button type="button" className="contact-btn contact-btn--outline" onClick={sendAnother}>
              Send another message
            </button>
          </div>
        ) : (
          <form className="contact-form" onSubmit={onSubmit} noValidate={false}>
            <h2 className="contact-form__title">Send a message</h2>

            <div className="contact-row">
              <div className="contact-field">
                <label htmlFor="contact-name">Name</label>
                <input
                  id="contact-name"
                  type="text"
                  autoComplete="name"
                  value={form.name}
                  onChange={set("name")}
                  required
                  minLength={2}
                  maxLength={120}
                  placeholder="Your name"
                  disabled={status === "sending"}
                />
              </div>
              <div className="contact-field">
                <label htmlFor="contact-email">Email</label>
                <input
                  id="contact-email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={set("email")}
                  required
                  maxLength={200}
                  placeholder="you@example.com"
                  disabled={status === "sending"}
                />
              </div>
            </div>

            <div className="contact-field">
              <label htmlFor="contact-topic">Topic</label>
              <select
                id="contact-topic"
                value={form.topic}
                onChange={set("topic")}
                disabled={status === "sending"}
              >
                {TOPICS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="contact-field">
              <label htmlFor="contact-message">Message</label>
              <textarea
                id="contact-message"
                rows={7}
                value={form.message}
                onChange={set("message")}
                required
                maxLength={MESSAGE_MAX}
                placeholder="How can we help? Include your order number if it is about an order."
                disabled={status === "sending"}
              />
              <span className="contact-count">
                {form.message.length}/{MESSAGE_MAX}
              </span>
            </div>

            {/* Honeypot: hidden from people, filled by bots */}
            <input
              className="contact-hp"
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={form.website}
              onChange={set("website")}
            />

            {error ? (
              <p className="contact-error" role="alert">
                {error}
              </p>
            ) : null}

            <button type="submit" className="contact-btn" disabled={status === "sending"}>
              {status === "sending" ? "Sending…" : "Send message"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
