"use client";

/**
 * Account Menu Component
 *
 * Compact dropdown with the signed-in customer's Orders, Returns and Disputes
 * links. Callers decide when to render it (authenticated customers only).
 *
 * @module components/customers/AccountMenu
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  IoAlertCircleOutline,
  IoChevronDown,
  IoPulseOutline,
  IoReceiptOutline,
  IoReturnUpBackOutline,
} from "react-icons/io5";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Dropdown entries (Returns lives in the canceled/returned tab of the orders page) */
const ACCOUNT_LINKS = [
  { href: "/activities/orders", label: "Orders", description: "Track your purchases", Icon: IoReceiptOutline },
  { href: "/activities/returns", label: "Returns", description: "Canceled and returned orders", Icon: IoReturnUpBackOutline },
  { href: "/activities/disputes", label: "Disputes", description: "Follow up on open issues", Icon: IoAlertCircleOutline },
];

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {Object} props
 * @param {string} [props.classPrefix="buyer-menu"] - BEM-style prefix for the element classes
 * @returns {JSX.Element}
 */
export default function AccountMenu({ classPrefix = "buyer-menu" }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className={classPrefix} ref={rootRef} style={{width: "fit-content"}}>
      <button
        type="button"
        className={`${classPrefix}__trigger`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Activities: orders, returns and disputes"
        title="Activities"
        onClick={() => setOpen((value) => !value)}
      >
        <IoPulseOutline size={20} />
        <small>Activities</small>
        <IoChevronDown size={12} className={`${classPrefix}__chevron`} />
      </button>
      {open ? (
        <div className={`${classPrefix}__list`} role="menu">
          {ACCOUNT_LINKS.map(({ href, label, description, Icon }) => (
            <Link
              key={label}
              href={href}
              role="menuitem"
              className={`${classPrefix}__item`}
              onClick={() => setOpen(false)}
            >
              <span className={`${classPrefix}__icon`}>
                <Icon size={18} />
              </span>
              <span className={`${classPrefix}__text`}>
                <span className={`${classPrefix}__label`}>{label}</span>
                <small className={`${classPrefix}__desc`}>{description}</small>
              </span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
