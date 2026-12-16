"use client";

/**
 * Auth Gate Link Component
 *
 * Link that checks the visitor's session on click. Signed-in visitors go
 * straight to `href`; everyone else is sent to the login page first and
 * returned to `href` once they have authenticated (login `next` parameter).
 *
 * Renders a real anchor so open-in-new-tab and middle-click keep working.
 *
 * @module components/home/AuthGateLink
 */

import React, { useState } from "react";
import { useRouter } from "next/navigation";

// ============================================================================
// CONSTANTS
// ============================================================================

const AUTH_URL = "/api/user/authorization";
const LOGIN_PATH = "/auth/login";

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Checks whether the current visitor has a valid session for the role
 * @param {"entrepreneur"|"customer"} role
 * @returns {Promise<boolean>}
 */
async function hasActiveSession(role) {
  try {
    const response = await fetch(AUTH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ role }),
    });
    if (!response.ok) return false;
    const data = await response.json().catch(() => ({}));
    return Boolean(data?.bool);
  } catch {
    return false;
  }
}

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {string} props.href - Destination that requires authentication
 * @param {"entrepreneur"|"customer"} [props.role="entrepreneur"] - Account type the destination needs
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children
 * @returns {JSX.Element}
 */
export default function AuthGateLink({ href, role = "entrepreneur", className = "", children }) {
  const router = useRouter();
  const [isChecking, setIsChecking] = useState(false);

  // ============================================================================
  // HANDLERS
  // ============================================================================

  /** @param {React.MouseEvent<HTMLAnchorElement>} event */
  const handleClick = async (event) => {
    // Let the browser handle modified clicks (new tab / window / download)
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    if (isChecking) return;

    setIsChecking(true);
    const signedIn = await hasActiveSession(role);

    if (signedIn) {
      router.push(href);
      return;
    }

    const params = new URLSearchParams({ next: href });
    router.push(`${LOGIN_PATH}?${params.toString()}`);
  };

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <a
      href={href}
      className={className}
      aria-busy={isChecking}
      onClick={handleClick}
      style={isChecking ? { opacity: 0.75, pointerEvents: "none" } : undefined}
    >
      {children}
    </a>
  );
}
