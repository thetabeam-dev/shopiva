"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSelector } from "react-redux";
import Image from "next/image";
import { getStoredEntrepreneurShopId } from "../../../lib/entrepreneurDefaultShop";

import home_svg from "../../../svgs/home-1-svgrepo-com (2).svg";
import product_svg from "../../../svgs/product-service-campaign-svgrepo-com.svg";
import dispute_svg from "../../../svgs/domestic-dispute-svgrepo-com.svg";
import order_svg from "../../../svgs/order-completed-svgrepo-com (1).svg";
import inventory_svg from "../../../svgs/store-inventory-inventory-stock-supply-svgrepo-com (1).svg";
import settings_svg from "../../../svgs/settings-svgrepo-com (7).svg";
import transaction_svg from "../../../svgs/transaction-minus-svgrepo-com.svg";
import wallet_svg from "../../../svgs/wallet-svgrepo-com.svg";

import "./assets/nav.css";

function normalizePath(pathname) {
  const raw = (pathname || "").split("?")[0];
  return raw.replace(/\/+$/, "") || "/";
}

function pathMatchesSegment(pathname, segment) {
  const path = normalizePath(pathname);
  if (!segment || segment === "overview") {
    return path === "/entrepreneur";
  }
  const prefix = `/entrepreneur/${segment}`;
  return path === prefix || path.startsWith(`${prefix}/`);
}

const NAV_ITEMS = [
  { key: "overview", label: "Overview", icon: home_svg, link: "" },
  { key: "orders", label: "Orders", icon: order_svg, link: "orders" },
  {
    key: "products",
    label: "Products",
    icon: product_svg,
    link: "product",
    submenu: [
      { link: "product", label: "Manage Products" },
      { link: "product/create-product", label: "Add Products" },
    ],
  },
  { key: "inventory", label: "Inventory", icon: inventory_svg, link: "inventory" },
  { key: "transaction", label: "Transactions", icon: transaction_svg, link: "transaction" },
  { key: "wallet", label: "Wallet", icon: wallet_svg, link: "wallet" },
  { key: "disputes", label: "Disputes", icon: dispute_svg, link: "disputes" },
  {
    key: "settings",
    label: "Settings",
    icon: settings_svg,
    link: "settings/payout",
    submenu: [
      { link: "settings/shop", label: "Shop setup" },
      { link: "settings/payout", label: "Payout setup" },
      { link: "settings/integrations/whatsapp", label: "WhatsApp Business" },
    ],
  },
];

function itemIsActive(pathname, item) {
  if (item.submenu?.length) {
    return item.submenu.some((sub) => pathMatchesSegment(pathname, sub.link));
  }
  return pathMatchesSegment(pathname, item.link);
}

export default function Nav() {
  const router = useRouter();
  const pathname = usePathname();
  const entrepreneurShop = useSelector((s) => s.entrepreneur_shop?.shop);
  const [openMenu, setOpenMenu] = useState("");

  const activeShopId =
    entrepreneurShop?.id ??
    entrepreneurShop?.shop_id ??
    entrepreneurShop?.shopId ??
    getStoredEntrepreneurShopId();

  const openItem = NAV_ITEMS.find((item) => item.key === openMenu) ?? null;

  const goTo = (link) => {
    setOpenMenu("");
    if (String(link).split("/").splice(-1)[0] === "shop") {
      if (activeShopId != null) {
        window.open(`/entrepreneur/shop/${activeShopId}`, "_blank");
        return;
      }
    }
    router.push(link ? `/entrepreneur/${link}` : "/entrepreneur");
  };

  const onItemClick = (item) => {
    if (item.submenu?.length) {
      setOpenMenu((prev) => (prev === item.key ? "" : item.key));
      return;
    }
    goTo(item.link);
  };

  return (
    <>
      {openItem ? (
        <div
          className="entrepreneur-bottom-nav-sheet-backdrop"
          onClick={() => setOpenMenu("")}
        >
          <div
            className="entrepreneur-bottom-nav-sheet"
            role="menu"
            aria-label={openItem.label}
            onClick={(event) => event.stopPropagation()}
          >
            {openItem.submenu.map((subItem) => {
              const active = pathMatchesSegment(pathname, subItem.link);
              return (
                <button
                  key={subItem.link}
                  type="button"
                  role="menuitem"
                  className={`entrepreneur-bottom-nav-sheet__item${active ? " is-active" : ""}`}
                  onClick={() => goTo(subItem.link)}
                >
                  {subItem.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <nav className="entrepreneur-bottom-nav" aria-label="Vendor">
        {NAV_ITEMS.map((item) => {
          const active = itemIsActive(pathname, item) || openMenu === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={`entrepreneur-bottom-nav__item${active ? " is-active" : ""}`}
              onClick={() => onItemClick(item)}
              aria-current={active ? "page" : undefined}
              aria-expanded={item.submenu?.length ? openMenu === item.key : undefined}
            >
              <Image
                src={item.icon}
                alt=""
                width={18}
                height={18}
                className="entrepreneur-bottom-nav__icon"
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
