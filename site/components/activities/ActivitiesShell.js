"use client";

/**
 * Activities Shell Component
 *
 * Dashboard frame for the customer Activities area: a sidebar listing the
 * activities (orders, returns, disputes) next to a titled content column.
 * Each activity is its own route under `/activities`. Below 1200px the sidebar is a
 * drawer that slides in from the left, opened from the menu button in the page header.
 *
 * @module components/activities/ActivitiesShell
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IoAlertCircleOutline,
  IoClose,
  IoHeadsetOutline,
  IoHelpCircleOutline,
  IoMenuOutline,
  IoReceiptOutline,
  IoReturnUpBackOutline,
  IoStarOutline,
  IoWalletOutline,
} from "react-icons/io5";
import { ActivityDetailProvider, useActivityDetail } from "./ActivityDetailContext";
import ActivityDetailPanel from "./ActivityDetailPanel";
import logo_img from "../../images/Deedyte.png";
import "./assets/xxl.css";
import "./assets/s.css";
import Image from "next/image";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Sidebar activities with the copy shown in the page header */
const ACTIVITIES = [
  {
    href: "/activities/orders",
    label: "Orders",
    Icon: IoReceiptOutline,
    title: "Orders",
    subtitle: "Track your protected orders from payment to delivery.",
  },
  {
    href: "/activities/returns",
    label: "Returns",
    Icon: IoReturnUpBackOutline,
    title: "Returns",
    subtitle: "Follow the items you sent back to sellers.",
  },
  {
    href: "/activities/disputes",
    label: "Disputes",
    Icon: IoAlertCircleOutline,
    title: "Disputes",
    subtitle: "Issues raised on your orders, from open to resolved.",
  },
];

/** Header copy for the reviews page (listed under "Others" in the sidebar) */
const REVIEWS_ACTIVITY = {
  href: "/activities/reviews",
  title: "Product reviews",
  subtitle: "Rate the items you received to help other buyers.",
};

/** Secondary sidebar links */
const OTHER_LINKS = [
  { href: "/wallet", label: "Wallet", Icon: IoWalletOutline },
  { href: "/activities/reviews", label: "Product reviews", Icon: IoStarOutline },
  { href: "/#faqs", label: "Faqs", Icon: IoHelpCircleOutline },
  { href: "/contact", label: "Support", Icon: IoHeadsetOutline },
];

/** Matches the stylesheet breakpoint where the sidebar becomes a drawer */
const DRAWER_MAX_WIDTH = 1199;

// ============================================================================
// HELPERS
// ============================================================================

/**
 * @param {string} pathname
 * @param {string} href
 * @returns {boolean}
 */
function isActive(pathname, href) {
  const path = (pathname || "").split("?")[0].replace(/\/+$/, "") || "/";
  return path === href || path.startsWith(`${href}/`);
}

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {React.ReactNode} props.children - Activity page content
 * @returns {JSX.Element}
 */
export default function ActivitiesShell({ children }) {
  return (
    <ActivityDetailProvider>
      <ActivitiesFrame>{children}</ActivitiesFrame>
    </ActivityDetailProvider>
  );
}

/**
 * Frame with sidebar, content column and (when a record is open) the detail column
 * @param {Object} props
 * @param {React.ReactNode} props.children
 * @returns {JSX.Element}
 */
function ActivitiesFrame({ children }) {
  const pathname = usePathname();
  const { selected, closeDetail } = useActivityDetail();
  const [navOpen, setNavOpen] = useState(false);
  const previousPath = useRef(pathname);

  // Leaving an activity closes its open detail and the navigation drawer.
  // The first render keeps a detail opened from the WhatsApp order link.
  useEffect(() => {
    if (previousPath.current !== pathname) {
      closeDetail();
      previousPath.current = pathname;
    }
    setNavOpen(false);
  }, [pathname, closeDetail]);

  // Escape closes the drawer; the page behind it must not scroll on small screens
  useEffect(() => {
    if (!navOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setNavOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);

    const isDrawer = window.matchMedia(`(max-width: ${DRAWER_MAX_WIDTH}px)`).matches;
    const previousOverflow = document.body.style.overflow;
    if (isDrawer) document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [navOpen]);

  const current =
    [...ACTIVITIES, REVIEWS_ACTIVITY].find((item) => isActive(pathname, item.href)) || ACTIVITIES[0];

  return (
    <div className={`act-page${selected ? " act-page--detail" : ""}`}>
      <div
        className={`act-nav-backdrop${navOpen ? " is-open" : ""}`}
        onClick={() => setNavOpen(false)}
        aria-hidden="true"
      />
      <div
        id="act-sidebar"
        className={`act-sidebar${navOpen ? " is-open" : ""}`}
        role="complementary"
        aria-label="Activities navigation"
      >
        <div className="act-sidebar__top">
          <Link href="/" className="act-brand" aria-label="DeeDyte home">
            <Image src={logo_img} alt="" className="act-brand__logo" />
            <span className="act-brand__name">DeeDyte</span>
          </Link>
          <button
            type="button"
            className="act-menu-btn act-menu-btn--close"
            onClick={() => setNavOpen(false)}
            aria-label="Close menu"
          >
            <IoClose size={20} />
          </button>
        </div>

        <p className="act-sidebar__label">Activities</p>
        <nav aria-label="Orders, returns and disputes">
          <ul className="act-nav">
            {ACTIVITIES.map(({ href, label, Icon }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    className={`act-nav__link${active ? " is-active" : ""}`}
                    aria-current={active ? "page" : undefined}
                  >
                    <Icon size={18} />
                    <span>{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <p className="act-sidebar__label act-sidebar__label--others">Others</p>
        <ul className="act-nav">
          {OTHER_LINKS.map(({ href, label, Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className={`act-nav__link${isActive(pathname, href) ? " is-active" : ""}`}
                aria-current={isActive(pathname, href) ? "page" : undefined}
              >
                <Icon size={18} />
                <span>{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <div className="act-content">
        <div className="act-header">
          <button
            type="button"
            className="act-menu-btn act-menu-btn--open"
            onClick={() => setNavOpen(true)}
            aria-label="Open menu"
            aria-expanded={navOpen}
            aria-controls="act-sidebar"
          >
            <IoMenuOutline size={22} />
          </button>
          <div className="act-header__text">
            <h1 className="act-header__title">{current.title}</h1>
            <p className="act-header__subtitle">{current.subtitle}</p>
          </div>
          <Link href="/" className="act-header__back">
            Back to home
          </Link>
        </div>
        {children}
      </div>

      <ActivityDetailPanel />
    </div>
  );
}
