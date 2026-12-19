"use client";

/**
 * App Component
 * 
 * Main application wrapper that handles:
 * - User role detection (customer vs entrepreneur)
 * - Layout selection based on route
 * - Redux and session provider setup
 * 
 * @module app/App
 */

// ============================================================================
// IMPORTS
// ============================================================================

import { usePathname } from "next/navigation";
import React from "react";
import { Provider } from "react-redux";
import { SessionProvider } from "next-auth/react";
import store from "../redux/store";
import AuthLayout from "../layouts/Auth";
import DownloadAppGate, { isWebAllowedPath } from "../components/DownloadAppGate";
import ActivityLiveListener from "../components/ActivityLiveListener";

// Entrepreneur Layout Imports
import EntrepreneurRestrictedLayout from "../layouts/Entrepreneur/Restricted";
import EntrepreneurFreeLayout from "../layouts/Entrepreneur/Free";

// Customer Layout Imports
import CustomerFreeLayout from "../layouts/Customer/Free";
import CustomerRestrictedLayout from "../layouts/Customer/Restricted";
import { requiresAuth } from "../reusables/verifyAuth";

// ============================================================================
// CONSTANTS
// ============================================================================

/** User role identifiers */
const USER_ROLES = {
  CUSTOMER: 0,
  ENTREPRENEUR: 1,
};

/** Auth page identifiers (also used for /auth/* unified auth) */
const AUTH_PAGES = ["signup", "login", "wait-list", "shop", "password-recovery", "whatsapp"];

/** Shared legal / company info pages (global; not role-scoped) */
const PUBLIC_INFO_PATHS = [
  "/",
  "/privacy-policy",
  "/terms-of-use",
  "/about",
  "/legal",
  "/contact",
  "/blogs",
  "/how-it-works",
  "/download",
  "/partner",
  "/pricing",
];

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Customer vs entrepreneur shell: any segment `entrepreneur` → vendor app;
 * any segment `customer` → customer app. Entrepreneur wins if both appear.
 *
 * @param {string} pathname
 * @returns {number | null} USER_ROLES value or null
 */
function roleFromPathSegments(pathname) {
  const segments = pathname.toLowerCase().split("/").filter(Boolean);
  if (segments.includes("entrepreneur")) return USER_ROLES.ENTREPRENEUR;
  if (segments.includes("customer")) return USER_ROLES.CUSTOMER;
  return null;
}

/**
 * Global informational/legal pages shared by entrepreneurs and customers.
 * @param {string} pathname
 * @returns {boolean}
 */
function isPublicInfoPage(pathname) {
  const path = ((pathname || "").split("?")[0].replace(/\/+$/, "") || "/");
  return PUBLIC_INFO_PATHS.some((p) => {
    if (p === "/") return path === "/";
    return path === p || path.startsWith(`${p}/`);
  });
}

/**
 * Checks if the current path is an authentication page
 * @param {string} pathname - Current route pathname
 * @returns {boolean} True if on auth page
 */
const isAuthPage = (pathname) => {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length < 2) return false;
  if (parts[0] === "auth") {
    return AUTH_PAGES.includes(parts[1]);
  }
  // /entrepreneur/shop uses AuthLayout (create-shop); /entrepreneur/shop/[id] needs Restricted + verifyAuth
  if (parts[0] === "entrepreneur") {
    if (parts[1] === "shop" && parts.length > 2) return false;
    return AUTH_PAGES.includes(parts[1]);
  }
  return false;
};

/**
 * Checks if the current path requires a free (public) layout
 * Country/locale marketing pages use a 2-letter first segment, e.g. `/ng`, `/ng/pricing`,
 * or legacy `/entrepreneur/ng`, `/customer/ng`.
 * @param {string} pathname - Current route pathname
 * @returns {boolean} True if free layout should be used
 */
const isFreeLayout = (pathname) => {
  const segments = (pathname || "").split("/").filter(Boolean);
  if (segments.length === 0) return false;

  // Index locale pages: /ng, /ng/pricing, ...
  if (segments[0].length === 2) return true;

  // Role-scoped locale pages: /entrepreneur/ng, /customer/ng, ...
  if (
    (segments[0] === "entrepreneur" || segments[0] === "customer") &&
    segments[1]?.length === 2
  ) {
    return true;
  }

  return false;
};

// ============================================================================
// MAIN APP COMPONENT
// ============================================================================

/**
 * Main App component that wraps the entire application
 * 
 * @param {Object} props - Component props
 * @param {Object} props.session - NextAuth session object
 * @param {React.ReactNode} props.children - Child components
 * @returns {JSX.Element} The wrapped application
 */
export default function App({ session, children }) {
  const pathname = usePathname();

  return (
    <>
      <ActivityLiveListener />
      <AppShell session={session} pathname={pathname}>{children}</AppShell>
      {/* {isWebAllowedPath(pathname) ? null : <DownloadAppGate />} */}
    </>
  );
}

function isWhatsAppIntegrationPage(pathname) {
  const path = ((pathname || "").split("?")[0].replace(/\/+$/, "") || "/");
  return path === "/whatsapp" || path.startsWith("/whatsapp/");
}

function AppShell({ session, pathname, children }) {

  // One authoritative shell for shared legal/company pages
  if (isPublicInfoPage(pathname)) {
    return (
      <SessionProvider session={session}>
        <Provider store={store}>
          <EntrepreneurFreeLayout>{children}</EntrepreneurFreeLayout>
        </Provider>
      </SessionProvider>
    );
  }

  // Meta Embedded Signup handoff pages: no marketplace chrome.
  if (isWhatsAppIntegrationPage(pathname)) {
    return (
      <SessionProvider session={session}>
        <Provider store={store}>{children}</Provider>
      </SessionProvider>
    );
  }

  const role = roleFromPathSegments(pathname) ?? USER_ROLES.CUSTOMER;

  return (
    <SessionProvider session={session}>
      <Provider store={store}>
        {role === USER_ROLES.CUSTOMER ? (
          <Customer>{children}</Customer>
          // <></>
        ) : (
          <Entrepreneur>{children}</Entrepreneur>
        )}
      </Provider>
    </SessionProvider>
  );
}

// ============================================================================
// ENTREPRENEUR LAYOUT WRAPPER
// ============================================================================

/**
 * Entrepreneur layout wrapper component
 * Determines which layout to use based on current route
 * 
 * @param {Object} props - Component props
 * @param {React.ReactNode} props.children - Child components
 * @returns {JSX.Element} Appropriate entrepreneur layout
 */
function Entrepreneur({ children }) {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const isShopDetailPage =
    segments[0] === "entrepreneur" && segments[1] === "shop" && segments.length > 2;

  // Shop detail/editor route renders full-width page without dashboard chrome.
  if (isShopDetailPage) {
    return <>{children}</>;
  }

  // Auth pages use AuthLayout
  if (isAuthPage(pathname)) {
    return <AuthLayout>{children}</AuthLayout>;
  }

  if (isFreeLayout(pathname)) {
    return <EntrepreneurFreeLayout>{children}</EntrepreneurFreeLayout>;
  }

  return <EntrepreneurRestrictedLayout>{children}</EntrepreneurRestrictedLayout>;
}

// ============================================================================
// CUSTOMER LAYOUT WRAPPER
// ============================================================================

/**
 * Buyer shopping surfaces (home, PDP, vendors, shop storefront) use the
 * restricted shell so store marketing CSS does not break the product feed.
 * @param {string} pathname
 */
function usesBuyerShoppingShell(pathname) {
  const path = (pathname || "").split("?")[0].replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "vendors" || parts[0] === "explore") return true;
  // Product detail /{id} and category listing /{category}
  if (parts.length === 1) return true;
  // Public shop storefront: /store/{slug} (not /store/cart etc.)
  if (
    parts[0] === "store" &&
    parts.length >= 2 &&
    !["cart", "checkouts", "orders", "disputes", "inbox"].includes(parts[1])
  ) {
    return true;
  }
  return false;
}

/**
 * Customer layout wrapper component
 *
 * @param {Object} props - Component props
 * @param {React.ReactNode} props.children - Child components
 * @returns {JSX.Element} Customer layout (or Auth layout)
 */
function Customer({ children }) {
  const pathname = usePathname();

  // Auth pages use AuthLayout
  if (isAuthPage(pathname)) {
    return <AuthLayout>{children}</AuthLayout>;
  }

  if (requiresAuth(pathname) || usesBuyerShoppingShell(pathname)) {
    return <CustomerRestrictedLayout>{children}</CustomerRestrictedLayout>;
  }

  return <CustomerFreeLayout>{children}</CustomerFreeLayout>;
}
