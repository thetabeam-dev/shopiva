/**
 * Aside (Sidebar) Component
 *
 * Main navigation sidebar for the entrepreneur dashboard.
 *
 * @module components/entrepreneur/aside/Aside
 */

"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSelector } from "react-redux";
import { getStoredEntrepreneurShopId } from "../../../lib/entrepreneurDefaultShop";
import Image from "next/image";
import logo from "../../../images/Deedyte.png";

import "./assets/aside.css";

import home_svg from "../../../svgs/home-1-svgrepo-com (2).svg";
import product_svg from "../../../svgs/product-service-campaign-svgrepo-com.svg";
import dispute_svg from "../../../svgs/domestic-dispute-svgrepo-com.svg";
import order_svg from "../../../svgs/order-completed-svgrepo-com (1).svg";
import inventory_svg from "../../../svgs/store-inventory-inventory-stock-supply-svgrepo-com (1).svg";
import settings_svg from "../../../svgs/settings-svgrepo-com (7).svg";
import transaction_svg from "../../../svgs/transaction-minus-svgrepo-com.svg";
import wallet_svg from "../../../svgs/wallet-svgrepo-com.svg";

function normalizeEntrepreneurPath(pathname) {
  const raw = (pathname || "").split("?")[0];
  return raw.replace(/\/+$/, "") || "/";
}

function pathMatchesSegment(pathname, segment) {
  const p = normalizeEntrepreneurPath(pathname);
  if (segment === "" || segment === "overview") {
    return p === "/entrepreneur";
  }
  const prefix = `/entrepreneur/${segment}`;
  return p === prefix || p.startsWith(`${prefix}/`);
}

function getMostSpecificSubmenuMatch(submenu, pathname) {
  if (!Array.isArray(submenu) || submenu.length === 0) return null;
  const matches = submenu.filter((sub) => pathMatchesSegment(pathname, sub.link));
  if (!matches.length) return null;
  return matches.reduce((best, cur) => (cur.link.length > best.link.length ? cur : best));
}

const NAV_ITEMS = {
  overview: { icon: home_svg, label: "Overview", hasSubmenu: false },
  orders: { icon: order_svg, label: "Orders", hasSubmenu: false },
  products: {
    icon: product_svg,
    label: "Products",
    hasSubmenu: true,
    submenu: [
      { link: "product", label: "Manage Products" },
      { link: "product/create-product", label: "Add Products" },
    ],
  },
  inventory: { icon: inventory_svg, label: "Inventory", hasSubmenu: false },
  transaction: { icon: transaction_svg, label: "Transactions", hasSubmenu: false },
  wallet: { icon: wallet_svg, label: "Wallet", hasSubmenu: false },
  disputes: { icon: dispute_svg, label: "Disputes", hasSubmenu: false },
  settings: {
    icon: settings_svg,
    label: "Settings",
    hasSubmenu: true,
    submenu: [
      { link: "settings/shop", label: "Shop setup" },
      { link: "settings/payout", label: "Payout setup" },
      { link: "settings/integrations/whatsapp", label: "WhatsApp Business" },
    ],
  },
};

function Chevron({ open }) {
  return (
    <svg
      className={`aside-chevron${open ? " is-open" : ""}`}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export default function Aside() {
  const pathname = usePathname();
  const entrepreneurShop = useSelector((s) => s.entrepreneur_shop?.shop);
  const shopName = String(entrepreneurShop?.name ?? "").trim() || "Vendor";
  const shopInitials =
    shopName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "V";

  const [accordionState, setAccordionState] = useState({
    products: false,
    settings: false,
  });

  const activeShopId =
    entrepreneurShop?.id ??
    entrepreneurShop?.shop_id ??
    entrepreneurShop?.shopId ??
    getStoredEntrepreneurShopId();

  useEffect(() => {
    setAccordionState((prev) => {
      const next = { ...prev };
      let changed = false;
      Object.entries(NAV_ITEMS).forEach(([key, item]) => {
        if (!item.hasSubmenu || !item.submenu?.length) return;
        const match = getMostSpecificSubmenuMatch(item.submenu, pathname);
        if (match && !next[key]) {
          next[key] = true;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [pathname]);

  const handleNavigation = (link) => {
    if (link.split("/").splice(-1)[0] === "shop") {
      if (activeShopId != null) {
        window.open(`/entrepreneur/shop/${activeShopId}`, "_blank");
        return;
      }
    }
    window.location.href = link ? `/entrepreneur/${link}` : "/entrepreneur";
  };

  const toggleAccordion = (menu) => {
    setAccordionState((prev) => ({
      ...prev,
      [menu]: !prev[menu],
    }));
  };

  const renderNavItem = (key, item) => {
    if (item.hasSubmenu) return renderAccordionItem(key, item);

    const simpleActive = pathMatchesSegment(pathname, key);
    return (
      <li key={key || "overview"}>
        <button
          type="button"
          onClick={() => handleNavigation(key)}
          className={`aside-link${simpleActive ? " is-active" : ""}`}
          aria-current={simpleActive ? "page" : undefined}
        >
          <Image src={item.icon} width={18} height={18} alt="" className="aside-link__icon" />
          <span>{item.label}</span>
        </button>
      </li>
    );
  };

  const renderAccordionItem = (key, item) => {
    const isOpen = accordionState[key];
    const activeSub = getMostSpecificSubmenuMatch(item.submenu, pathname);
    const parentActive = !!activeSub;

    return (
      <li key={key}>
        <button
          type="button"
          onClick={() => toggleAccordion(key)}
          className={`aside-link${parentActive ? " is-active" : ""}`}
          aria-expanded={isOpen}
        >
          <Image src={item.icon} width={18} height={18} alt="" className="aside-link__icon" />
          <span>{item.label}</span>
          <Chevron open={isOpen} />
        </button>

        {isOpen ? (
          <ul className="aside-submenu">
            {item.submenu.map((subItem) => {
              const subActive = activeSub?.link === subItem.link;
              return (
                <li key={subItem.link}>
                  <button
                    type="button"
                    onClick={() => handleNavigation(subItem.link)}
                    className={`aside-sublink${subActive ? " is-active" : ""}`}
                    aria-current={subActive ? "page" : undefined}
                  >
                    {subItem.label}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <div className="aside-cnt">
      <div className="aside-brand">
        <Image src={logo} width={28} height={28} alt="" className="aside-brand__logo" />
        <div className="aside-brand__text">
          <strong>DeeDyte</strong>
          <span>{shopName}</span>
        </div>
      </div>

      <nav className="aside-nav" aria-label="Vendor">
        <ul className="aside-list">
          {Object.entries(NAV_ITEMS).map(([key, item]) =>
            renderNavItem(key === "overview" ? "" : key, item)
          )}
        </ul>
      </nav>

      <div className="aside-user">
        <span className="aside-user__avatar">{shopInitials}</span>
        <span className="aside-user__name">{shopName}</span>
      </div>
    </div>
  );
}
