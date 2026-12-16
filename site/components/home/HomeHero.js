/**
 * Home Hero Component
 *
 * Landing hero for `/`: headline, primary calls to action, trust points,
 * a lifestyle image, and a floating escrow order card.
 *
 * Uses namespaced `home-*` classes and <div> wrappers because the shared
 * entrepreneur layout styles bare `header`, `main section`, `h4`, etc.
 *
 * @module components/home/HomeHero
 */

import React from "react";
import Link from "next/link";
import PageH1 from "../PageH1";
import AuthGateLink from "./AuthGateLink";
import { APP_STORE_URL, PLAY_STORE_URL, SITE_VISION } from "../../lib/siteNavigation";

// Assets
import heroImage from "../../images/Online-Shop_12.webp";
import paystackLogo from "../../images/paystack-logo.png";
import Image from "next/image";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Short trust points shown under the call-to-action buttons */
const TRUST_POINTS = [
  { label: "Escrow-protected payments" },
  { label: "Chat with vendors" },
  { label: "Dispute resolution" },
];

/** Store badges (served from /public/svgs) */
const STORE_BADGES = [
  {
    href: APP_STORE_URL,
    src: "/svgs/app_store.svg",
    alt: "Download DeeDyte on the App Store",
    label: "App Store",
  },
  {
    href: PLAY_STORE_URL,
    src: "/svgs/play_store.svg",
    alt: "Download DeeDyte on Google Play",
    label: "Play Store",
  },
];

/** Feature highlights shown under the hero panel */
const FEATURE_HIGHLIGHTS = [
  {
    title: "Trusted Vendors",
    summary: "Browse products from many vendors and chat with sellers before you buy.",
    icon: (
      <>
        <path d="M3 9l1.5-5h15L21 9" />
        <path d="M4 9v11h16V9" />
        <path d="M9 20v-6h6v6" />
        <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
      </>
    ),
  },
  {
    title: "Flexible Delivery",
    summary: "Vendors set their delivery options, and you can follow every order stage in the app.",
    icon: (
      <>
        <path d="M2 6h11v10H2z" />
        <path d="M13 9h4l4 4v3h-8" />
        <circle cx="6.5" cy="17.5" r="1.8" />
        <circle cx="17.5" cy="17.5" r="1.8" />
      </>
    ),
  },
  {
    title: "Secure Payment",
    summary: "Escrow holds your payment until your order is confirmed, with dispute support if needed.",
    icon: (
      <>
        <path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3z" />
        <path d="M8.5 12l2.5 2.5L15.5 10" />
      </>
    ),
  },
];

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @returns {JSX.Element} The homepage hero
 */
export default function HomeHero() {
  // ============================================================================
  // RENDER HELPERS
  // ============================================================================

  /**
   * Renders a trust point chip
   * @param {{ label: string }} point
   * @param {number} index
   */
  const renderTrustPoint = (point, index) => (
    <div key={index} className="home-trust-item">
      <span className="home-trust-dot" aria-hidden="true" />
      {point.label}
    </div>
  );

  /**
   * Renders a feature highlight with its icon badge
   * @param {(typeof FEATURE_HIGHLIGHTS)[number]} feature
   */
  const renderFeature = (feature) => (
    <div key={feature.title} className="home-feature">
      <span className="home-feature-icon" aria-hidden="true">
        <svg
          width="30"
          height="30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ display: "block" }}
        >
          {feature.icon}
        </svg>
      </span>
      <div className="home-feature-text">
        <b className="home-feature-title">{feature.title}</b>
        <span className="home-feature-summary">{feature.summary}</span>
      </div>
    </div>
  );

  /**
   * Renders a store badge link
   * @param {(typeof STORE_BADGES)[number]} badge
   */
  const renderStoreBadge = (badge) => (
    <a
      key={badge.href}
      className="home-store-badge"
      href={badge.href}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Image src={badge.src} width={28} height={28} alt={badge.alt} unoptimized />
      <b>{badge.label}</b>
    </a>
  );

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <div className="home-page">
      <div className="home-hero">
        {/* Left: copy and calls to action */}
        <div className="home-hero-copy">
          <div className="home-eyebrow">Nigeria&apos;s safer marketplace</div>

          <PageH1 className="home-hero-title">{SITE_VISION}</PageH1>

          <p className="home-hero-text">
            Discover products from trusted vendors, chat before you buy, and pay
            with escrow protection so your money is safe until your order is
            right.
          </p>

          <div className="home-hero-actions">
            {/* <Link href="/about" className="home-btn home-btn--outline">
              Get Started
            </Link> */}
            <AuthGateLink href="/whatsapp/connect" className="home-btn home-btn--primary">
              Shop Now On WhatsApp
            </AuthGateLink>
            <Link href="#home-showcase" className="home-btn home-btn--outline">
              Shop Now 
            </Link>
            {/* <Link href="/about" className="home-btn home-btn--outline">
              Explore More
            </Link> */}
          </div>

          <div className="home-trust-row">
            {TRUST_POINTS.map(renderTrustPoint)}
          </div>

          <div className="home-store-row">{STORE_BADGES.map(renderStoreBadge)}</div>
        </div>

        {/* Right: lifestyle image with floating order card */}
        <div className="home-hero-visual">
          <div className="home-hero-image-frame">
            <Image
              className="home-hero-image"
              src={heroImage}
              alt="DeeDyte vendors preparing orders in their shop"
            />
          </div>

          <div className="home-order-card">
            <span className="home-order-logo">
              <Image src={paystackLogo} alt="Paystack" />
            </span>
            <div className="home-order-info">
              <span className="home-order-status">
                <span className="home-trust-dot" aria-hidden="true" />
                Escrow protected
              </span>
              <b className="home-order-title">Order #261 completed</b>
              <span className="home-order-sub">Funds released to the vendor</span>
            </div>
            <Link
              href="/how-it-works"
              className="home-order-link"
              aria-label="Learn how DeeDyte works"
            >
              &#8599;
            </Link>
          </div>
        </div>

        {/* <div className="home-hero-watermark" aria-hidden="true">
          DEEDYTE
        </div> */}

        {/* Feature highlights, pinned to the bottom of the hero */}
        <div className="home-features">{FEATURE_HIGHLIGHTS.map(renderFeature)}</div>
      </div>
    </div>
  );
}
