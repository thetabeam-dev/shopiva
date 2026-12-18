/**
 * Mobile navigation menu for the public site header.
 * Opens from the header menu button on small screens.
 */

import React from "react";
import {
  IoBagHandleOutline,
  IoCompassOutline,
  IoDownloadOutline,
  IoHelpCircleOutline,
  IoLogoWhatsapp,
  IoMailOutline,
  IoNewspaperOutline,
  IoPeopleOutline,
  IoStorefrontOutline,
} from "react-icons/io5";
import "./style.css";

const LINKS = [
  { href: "/explore", label: "Explore", Icon: IoCompassOutline },
  { href: "/whatsapp/connect", label: "Shop on WhatsApp", Icon: IoLogoWhatsapp },
  { href: "/#home-showcase", label: "Shop Now", Icon: IoBagHandleOutline },
  { href: "/download", label: "Download DeeDyte", Icon: IoDownloadOutline },
  { href: "/partner", label: "Partner With DeeDyte", Icon: IoPeopleOutline },
  { href: "/blogs", label: "Blog", Icon: IoNewspaperOutline },
  { href: "/how-it-works", label: "How it works", Icon: IoHelpCircleOutline },
  { href: "/contact", label: "Contact", Icon: IoMailOutline },
];

export default function MenuComp({ onClose, logged_in }) {
  const close = () => {
    if (typeof onClose === "function") onClose();
  };

  return (
    <div className="menu-floater" onClick={close} role="presentation">
      <div
        className="menu-floater-cnt"
        role="dialog"
        aria-label="Site menu"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="menu-floater-title">Menu</p>
        <ul>
          {LINKS.map((link) => (
            <li key={link.href}>
              <a href={link.href} onClick={close}>
                <link.Icon size={20} aria-hidden="true" />
                <span>{link.label}</span>
              </a>
            </li>
          ))}
        </ul>
        <div>
          <a className="menu-floater-sell" href="/entrepreneur/ng" onClick={close}>
            <IoStorefrontOutline size={20} aria-hidden="true" />
            <span>{logged_in ? "Continue Selling" : "Start Selling"}</span>
          </a>
        </div>
      </div>
    </div>
  );
}
