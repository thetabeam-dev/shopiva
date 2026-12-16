"use client";

import logo_img from "../images/Deedyte.png";
import {
  APP_STORE_URL,
  COMPANY_EMAIL,
  COMPANY_PHONE_DISPLAY,
  COMPANY_PHONE_TEL,
  LEGAL_AND_DOC_LINKS,
  PLAY_STORE_URL,
  PRIMARY_SITELINKS,
} from "../lib/siteNavigation";
import Image from "next/image";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <section className="footer-banner" aria-hidden="true" />

      <section className="footer-main">
        <div className="footer-brand">
          <div className="footer-logo-row">
            <a href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
              <Image
                className="footer-logo"
                src={logo_img}
                alt="Deedyte logo"
                width={48}
                height={48}
                style={{ width: 48, height: 48, objectFit: "contain" }}
              />
            </a>
          </div>
          <span className="footer-contact-spacer" aria-hidden="true" />
          <div>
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
          <h6 className="footer-heading">Get the app</h6>
          <ul className="footer-links">
            <li className="footer-link">
              <a href="/download" style={{ color: "#fff" }}>
                Download DeeDyte
              </a>
            </li>
            <li className="footer-link">
              <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" style={{ color: "#fff" }}>
                App Store
              </a>
            </li>
            <li className="footer-link">
              <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" style={{ color: "#fff" }}>
                Google Play
              </a>
            </li>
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

      <section className="footer-bottom copywright">
        <div className="footer-copyright">
          <small>&#169; Copyright {new Date().getFullYear()}</small>
        </div>

        <div className="footer-social">
          <ul className="footer-social-list">
            <li
              className="footer-social-item"
              onClick={() =>
                window.open("https://www.facebook.com/profile.php?id=61566898641430")
              }
            >
              <i className="fa-brands fa-facebook fa-lg footer-social-icon" />
            </li>
            <li
              className="footer-social-item"
              onClick={() =>
                window.open("https://x.com/Deedyte_shop?t=NgevY7O7ygFe_AW0C-OgSg&s=09")
              }
            >
              <i className="fa-brands fa-twitter fa-lg footer-social-icon" />
            </li>
            <li
              className="footer-social-item"
              onClick={() =>
                window.open("https://whatsapp.com/channel/0029VacobY6LY6d7M19cx90O")
              }
            >
              <i className="fa-brands fa-whatsapp fa-lg footer-social-icon" />
            </li>
            <li
              className="footer-social-item"
              onClick={() => window.open("https://youtube.com/@deedyte?si=Euobslo-XoWD0Kqc")}
            >
              <i className="fa-brands fa-youtube fa-lg footer-social-icon" />
            </li>
          </ul>
        </div>
      </section>
    </footer>
  );
}
