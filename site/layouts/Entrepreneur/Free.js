/**
 * Entrepreneur Free Layout Component
 * 
 * Public layout for entrepreneur landing and marketing pages.
 * Includes header with navigation, hero section, main content, and footer.
 * 
 * @module layouts/Entrepreneur/Free
 */

"use client";

// ============================================================================
// IMPORTS
// ============================================================================

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSelector } from "react-redux";

// Styles
import "../../app/entrepreneur/[id]/global.css";
import "../../app/entrepreneur/[id]/styles/s.css";
import "../../app/entrepreneur/[id]/styles/m.css";
import "../../app/entrepreneur/[id]/styles/l.css";
import "../../app/entrepreneur/[id]/styles/xl.css";
import "../../app/entrepreneur/[id]/styles/xxl.css";

// Assets
import menu_img from "../../svgs/menu-alt-2-svgrepo-com.svg";
import close_img from "../../svgs/close-square-svgrepo-com.svg";
import logo_img from "../../images/Deedyte.png";
import bitcoin_svg from "../../svgs/coin-vector-svgrepo-com.svg";
import ui_svg from "../../svgs/interface-ui-check-box-checkbox-todo-list-svgrepo-com.svg";
import globe_svg from "../../svgs/global-svgrepo-com.svg";
import connect_svg from "../../svgs/target-audience-svgrepo-com.svg";

// Components
import Solution from "../../components/floaters.js/Solution";
import Resources from "../../components/floaters.js/Resources";
import MenuComp from "../../components/floaters.js/Menu";
import HomeAccountMenu from "../../components/home/HomeAccountMenu";
import { LEGAL_AND_DOC_LINKS, PRIMARY_SITELINKS,
  COMPANY_EMAIL,
  COMPANY_PHONE_DISPLAY,
  COMPANY_PHONE_TEL,
} from "../../lib/siteNavigation";
import Image from "next/image";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Breakpoint for showing desktop navigation */
const DESKTOP_NAV_BREAKPOINT = 560;

/** Breakpoint for showing mobile menu */
const MOBILE_MENU_BREAKPOINT = 480;

/** Rotating headline messages */
const HEADLINE_MESSAGES = [
  "Get Your Store Global",
  "Get Your Brand Popular",
  "Get Your Business To The Next Level",
  "Get Your Permanent Customers",
];

/** Headline rotation interval in milliseconds */
const HEADLINE_INTERVAL = 5000;

/** Feature highlights for the summary section */
const FEATURE_HIGHLIGHTS = [
  {
    icon: connect_svg,
    title: "Designed For Smart Vendors",
  },
  {
    icon: globe_svg,
    title: "Reach Buyers Everywhere Quickly",
  },
  {
    icon: bitcoin_svg,
    title: "Payments In Naira Only",
  },
  {
    icon: ui_svg,
    title: "Simple Dashboard Easy Control",
  }

];

// ============================================================================
// ENTREPRENEUR FREE LAYOUT COMPONENT
// ============================================================================

/**
 * Public layout for entrepreneur-facing marketing pages
 * 
 * @param {Object} props - Component props
 * @param {React.ReactNode} props.children - Child components to render
 * @returns {JSX.Element} The free entrepreneur layout
 */
export default function EntrepreneurFreeLayout({ children }) {
  // ============================================================================
  // HOOKS & STATE
  // ============================================================================

  const pathname = usePathname();
  const normalizedPath = (pathname || "").replace(/\/+$/, "") || "/";
  /** Pages with a full-screen hero: the header stays pinned and turns solid once the hero scrolls away. */
  const hasPinnedHeader =
    normalizedPath === "/" || /^\/(entrepreneur|customer)\/[a-z]{2}$/i.test(normalizedPath);
  const { entrepreneur_id } = useSelector((state) => state.entrepreneur_id);

  // UI State
  const [loggedIn, setLoggedIn] = useState(false);
  const [menuActive, setMenuActive] = useState(false);
  const [solutionMenu, setSolutionMenu] = useState(false);
  const [resourcesMenu, setResourcesMenu] = useState(false);
  const [headlineIndex, setHeadlineIndex] = useState(0);
  const [screenWidth, setScreenWidth] = useState(0);
  const [pastHero, setPastHero] = useState(false);

  // ============================================================================
  // EFFECTS
  // ============================================================================

  // Update logged in state based on entrepreneur ID
  useEffect(() => {
    setLoggedIn(entrepreneur_id !== null);
  }, [entrepreneur_id]);

  // Rotate headline messages
  useEffect(() => {
    const intervalId = setInterval(() => {
      setHeadlineIndex((prev) => (prev + 1) % HEADLINE_MESSAGES.length);
    }, HEADLINE_INTERVAL);

    return () => clearInterval(intervalId);
  }, []);

  // Set screen width on mount
  useEffect(() => {
    setScreenWidth(window.innerWidth);
  }, []);

  // Hero pages only: track whether the hero has scrolled out of view so the
  // pinned header can switch from transparent to a solid bar.
  useEffect(() => {
    if (!hasPinnedHeader) {
      setPastHero(false);
      return undefined;
    }

    const updatePastHero = () => {
      // `/` uses `.home-hero`; the locale landing pages use the <header> hero element.
      const hero = document.querySelector(".home-hero") || document.querySelector("header");
      const header = document.querySelector(".header");
      if (!hero) return;
      const headerHeight = header ? header.offsetHeight : 0;
      setPastHero(hero.getBoundingClientRect().bottom <= headerHeight);
    };

    updatePastHero();
    window.addEventListener("scroll", updatePastHero, { passive: true });
    window.addEventListener("resize", updatePastHero);
    return () => {
      window.removeEventListener("scroll", updatePastHero);
      window.removeEventListener("resize", updatePastHero);
    };
  }, [hasPinnedHeader]);

  // Unlock document scroll (globals.css locks html/body to 100vh + overflow hidden)
  useEffect(() => {
    const html = document.documentElement;
    const mainElement = document.body.querySelector("main");

    const prev = {
      htmlOverflow: html.style.overflow,
      htmlHeight: html.style.height,
      bodyOverflow: document.body.style.overflow,
      bodyHeight: document.body.style.height,
      bodyBg: document.body.style.background,
      mainBg: mainElement?.style.background,
      mainOverflow: mainElement?.style.overflow,
      mainHeight: mainElement?.style.height,
    };

    html.style.overflow = "auto";
    html.style.height = "auto";
    document.body.style.overflow = "auto";
    document.body.style.height = "auto";
    document.body.style.background = "#fff";
    if (mainElement) {
      mainElement.style.background = "#fff";
      mainElement.style.overflow = "visible";
      mainElement.style.height = "auto";
    }

    return () => {
      html.style.overflow = prev.htmlOverflow;
      html.style.height = prev.htmlHeight;
      document.body.style.overflow = prev.bodyOverflow;
      document.body.style.height = prev.bodyHeight;
      document.body.style.background = prev.bodyBg;
      if (mainElement) {
        mainElement.style.background = prev.mainBg || "";
        mainElement.style.overflow = prev.mainOverflow || "";
        mainElement.style.height = prev.mainHeight || "";
      }
    };
  }, []);

  // ============================================================================
  // EVENT HANDLERS
  // ============================================================================

  /**
   * Handles menu toggle for mobile
   */
  const handleMenu = () => {
    if (solutionMenu) {
      setSolutionMenu(false);
    } else if (resourcesMenu) {
      setResourcesMenu(false);
    } else {
      setMenuActive(!menuActive);
    }
  };

  /**
   * Updates click option for dropdown menus
   * @param {string} option - The option clicked ('solutions' | 'resources')
   */
  const updateClickOpt = (option) => {
    if (option === "solutions") {
      setResourcesMenu(false);
      setSolutionMenu(!solutionMenu);
    } else {
      setSolutionMenu(false);
      setResourcesMenu(!resourcesMenu);
    }
  };

  // ============================================================================
  // RENDER HELPERS
  // ============================================================================

  /**
   * Checks if current page is the landing page
   */
  const isLandingPage = () => {
    const pathParts = pathname.split("/");
    return (
      pathParts.splice(0, 3)[2]?.length === 2 &&
      pathname.split("/").splice(-1)[0]?.length === 2
    );
  };

  /** About-page stylesheets are scoped to `.about-page` so they never leak into other routes. */
  const isAboutPage = normalizedPath === "/about" || normalizedPath.startsWith("/about/");
  const isPublicInfoPage =
    normalizedPath === "/" ||
    [
      "/privacy-policy",
      "/terms-of-use",
      "/about",
      "/legal",
      "/contact",
      "/how-it-works",
      "/blogs",
      "/download",
      "/partner",
      "/pricing",
    ].some(
      (path) => normalizedPath === path || normalizedPath.startsWith(`${path}/`),
    );

  /**
   * Renders the desktop navigation menu
   */
  const renderDesktopNav = () => (
    <section>
      {/* <ul>
        <li onClick={() => {
          setResourcesMenu(false);
          setSolutionMenu(!solutionMenu);
        }}>
          Solutions
        </li>
        
        <li onClick={() => {
          setSolutionMenu(false);
          setResourcesMenu(!resourcesMenu);
        }}>
          Resources
        </li>

        <li onClick={() => window.open("/entrepreneur/ng/pricing")}>
          Pricing
        </li>
      </ul> */}

      <ul>

        {normalizedPath === "/" ? (
          // Homepage: customer account dropdown (signed-in only) replaces the Contacts link
          <HomeAccountMenu />
        ) : (
          <li style={{ borderRadius: "7px" }} onClick={() => {
            // setSolutionMenu(false);
            // setResourcesMenu(!resourcesMenu);
            window.open("/contact")
          }}>
            Contacts
          </li>
        )}

        {/* <li onClick={() => window.open("/about")}>
          About
        </li> */}
      </ul>
    </section>
  );

  /**
   * Renders the mobile menu button
   */
  const renderMobileMenuButton = () => (
    <section style={{ marginRight: "10px" }} onClick={handleMenu}>
      <Image
        src={menuActive ? close_img : menu_img}
        style={{ height: "35px", width: "35px", borderRadius: "7px" }}
        alt="Menu toggle"
      />
    </section>
  );

  /**
   * Renders the hero video section
   */
  const renderHeroSection = () => (
    <div
      className="dashboard-head"
      style={{ position: "absolute", top: "0", left: "0", width: "100%" }}
    >
      <video
        style={{
          height: "100vh",
          width: "100%",
          objectFit: "cover",
          zIndex: "1000",
        }}
        src="https://pub-202deb1e2b0548a1bcc1e3ff1928ef61.r2.dev/WhatsApp_Video_2026-10-05_at_19.11.49.mp4"
        autoPlay
        loop
        muted
        playsInline
      >
        <source src="https://pub-202deb1e2b0548a1bcc1e3ff1928ef61.r2.dev/WhatsApp_Video_2026-10-05_at_19.11.49.mp4" type="video/mp4" />
      </video>

      {/* Headline Overlay */}
      <div id="tagline-cnt">
        <h4
          id="interval-text"
          style={{
            fontWeight: "200",
            zIndex: "2000",
            opacity: "1",
            color: "rgba(0, 146, 110, 1)",
          }}
        >
          {HEADLINE_MESSAGES[headlineIndex]}
        </h4>
      </div>

      {/* Tagline */}
      <div id="tagline">
        <h4
          style={{
            fontSize: "2vh",
            fontWeight: "500",
            color: "#fff",
            background: "rgba(0, 146, 110, 1)",
            borderRadius: "7px",
            width: "fit-content",
            padding: "10px",
          }}
        >
          Dream big, build fast, and grow far on Deedyte.
        </h4>
      </div>
    </div>
  );

  /**
   * Renders feature highlights
   */
  const renderFeatureHighlights = () => (
    <div
      className="dashboard-summary"
      style={{
        zIndex: "1000",
        height: "auto",
        borderRadius: "10px 10px 0px 0px",
        overflow: "auto",
       
      }}
    >
      <ul style={{ width: "100%", overflow: "auto", flexWrap: "nowrap",  background: "transparent"}}>
        {FEATURE_HIGHLIGHTS.map((feature, index) => (
          <li
            key={index}
            style={{
              display: "flex",
              margin: "0px 10px",
              flexShrink: "0",
              width: "250px",
              flexDirection: "column",
              justifyContent: "space-between",
              alignItems: "flex-start",
              paddingTop: "10px",
            }}
          >
            <div
              style={{
                background: "rgba(255, 255, 255, 0.1)",
                marginLeft: "5px",
                boxShadow: "0 4px 30px rgba(0, 0, 0, 0.1)",
                width: "fit-content",
                borderRadius: "7px",
              }}
            >
              <Image
                src={feature.icon}
                style={{ height: "50px", width: "50px", borderRadius: "7px" }}
                alt={feature.title}
              />
            </div>
            <div>
              <h4 style={{ color: "#fff", textAlign: "left" }}>
                {feature.title}
              </h4>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <div className={isAboutPage ? "about-page" : undefined} style={{ display: "contents" }}>
      {/* Header */}
      <div
        className="header"
        style={{
          // Hero pages: header stays pinned; it turns solid once the hero is out of view.
          position: hasPinnedHeader ? "fixed" : "absolute",
          top: "0",
          left: "0",
          zIndex: "10000",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          // The homepage account dropdown hangs below the header bar
          ...(normalizedPath === "/" ? { overflow: "visible" } : {}),
          ...(pastHero
            ? { background: "#fff", boxShadow: "0 2px 14px rgba(0, 53, 28, 0.12)" }
            : {}),
          transition: "background 0.2s ease, box-shadow 0.2s ease",
        }}
        
      >
        {/* Logo Section */}
        <section
          id="header-logoo-cnt"
          style={{
            flexDirection: "row",
            width: "fit-content",
            display: "flex",
            alignItems: "flex-end",
          }}
        >
          <a href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
            <Image
              src={logo_img}
              style={{ borderRadius: "7px" }}
              alt="Deedyte logo"
            />
          </a>
          &nbsp;
        </section>

        {/* Desktop Navigation */}
        {screenWidth > DESKTOP_NAV_BREAKPOINT && renderDesktopNav()}

        {/* Auth Buttons — hidden on small screens via CSS; mobile menu has Start Selling */}
        <section className="header-auth">
          <ul style={{
             background: "transparent"
          }}>
            {loggedIn && (
              <li style={{ borderRadius: "7px" }} onClick={() => { window.location.href = "/entrepreneur/ng"; }}>Continue Selling</li>
            )}
            <li style={{ borderRadius: "7px" }} onClick={() => { window.location.href = "/entrepreneur/ng"; }}>Start Selling</li>
          </ul>
        </section>

        {/* Mobile Menu Button */}
        {screenWidth < MOBILE_MENU_BREAKPOINT && renderMobileMenuButton()}
      </div>

      {!isPublicInfoPage ? (
        <header>
          {isLandingPage() && renderHeroSection()}
          {renderFeatureHighlights()}
        </header>
      ) : null}

      {/* Dropdown Menus */}
      {solutionMenu && <Solution />}
      {resourcesMenu && <Resources />}
      {menuActive && <MenuComp logged_in={loggedIn} updateClickOpt={updateClickOpt} />}

      {/* Main Content */}
      <main
        style={{
          overflow: "visible",
          height: "auto",
          minHeight: "auto",
          position: "relative",
        }}
      >
        {children}
      </main>

      {isPublicInfoPage ? (
      <footer className="site-footer">
        <section className="footer-banner" aria-hidden="true" />

        <section className="footer-main">
          {/* Logo */}
          <div className="footer-brand">
            <div className="footer-logo-row">
              <a href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
                <Image
                  className="footer-logo"
                  style={{ borderRadius: "7px" }}
                  src={logo_img}
                  alt="Deedyte logo"
                />
              </a>
            </div>
            <span className="footer-contact-spacer" aria-hidden="true" />
            <h6 className="footer-contact">
              <a href={`mailto:${COMPANY_EMAIL}`} style={{ color: "#fff", textDecoration: "none" }}>
                {COMPANY_EMAIL}
              </a>
            </h6>
            <h6 className="footer-contact" style={{ marginTop: 8 }}>
              <a href={`tel:${COMPANY_PHONE_TEL}`} style={{ color: "#fff", textDecoration: "none" }}>
                {COMPANY_PHONE_DISPLAY}
              </a>
            </h6>
          </div>

          <div className="footer-column">
            <h6 className="footer-heading">Explore</h6>
            <ul className="footer-links">
              {PRIMARY_SITELINKS.filter((link) => link.path !== "/pricing").map((link) => (
                <li className="footer-link" key={link.path}>
                  <a href={link.path} style={{ color: "#fff" }}>
                    {link.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="footer-column">
            <h6 className="footer-heading">Legal & docs</h6>
            <ul className="footer-links">
              {LEGAL_AND_DOC_LINKS.map((link) => (
                <li className="footer-link" key={link.path}>
                  <a href={link.path} style={{ color: "#fff" }}>
                    {link.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <hr className="footer-divider" />

        {/* Copyright & Social Links */}
        <section className="footer-bottom copywright">
          <div className="footer-copyright">
            <small>&#169; Copyright {new Date().getFullYear()}</small>
          </div>

          <div className="footer-social">
            <ul className="footer-social-list">
              <li
                className="footer-social-item"
                onClick={() =>
                  window.open(
                    "https://www.facebook.com/profile.php?id=61566898641430"
                  )
                }
              >
                <i className="fa-brands fa-facebook fa-lg footer-social-icon" />
              </li>
              <li
                className="footer-social-item"
                onClick={() =>
                  window.open(
                    "https://x.com/Deedyte_shop?t=NgevY7O7ygFe_AW0C-OgSg&s=09"
                  )
                }
              >
                <i className="fa-brands fa-twitter fa-lg footer-social-icon" />
              </li>
              <li
                className="footer-social-item"
                onClick={() =>
                  window.open(
                    "https://whatsapp.com/channel/0029VacobY6LY6d7M19cx90O"
                  )
                }
              >
                <i className="fa-brands fa-whatsapp fa-lg footer-social-icon" />
              </li>
              <li
                className="footer-social-item"
                onClick={() =>
                  window.open("https://youtube.com/@deedyte?si=Euobslo-XoWD0Kqc")
                }
              >
                <i className="fa-brands fa-youtube fa-lg footer-social-icon" />
              </li>
            </ul>
          </div>
        </section>
      </footer>
      ) : null}
    </div>
  );
}
