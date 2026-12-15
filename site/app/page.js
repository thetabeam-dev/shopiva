import HomeLanding from "../components/marketing/HomeLanding";
import { APP_STORE_URL, PLAY_STORE_URL } from "../lib/siteNavigation";

export const metadata = {
  title: "DeeDyte — Making Commerce Safe For Everyone",
  description:
    "DeeDyte is a Nigerian marketplace for safer buying and selling. Escrow protection, vendor chat, and dispute tools. Download on Google Play and the App Store.",
  alternates: {
    canonical: "https://www.deedyte.com/",
  },
};

/**
 * Server-rendered homepage so Google indexes both store links.
 * Interactive marketing content stays in the client landing component.
 */
export default function HomePage() {
  return (
    <>
      <nav
        aria-label="Download DeeDyte for Android and iOS"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          alignItems: "center",
          justifyContent: "center",
          padding: "10px 16px",
          background: "#F3FAF7",
          borderBottom: "1px solid #D7EDE5",
          fontSize: 14,
        }}
      >
        <span style={{ color: "#111", fontWeight: 600 }}>
          DeeDyte for Android and iOS:
        </span>
        <a
          href={PLAY_STORE_URL}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "#00926E", fontWeight: 700 }}
        >
          Get it on Google Play
        </a>
        <span aria-hidden="true" style={{ color: "#9CA3AF" }}>
          ·
        </span>
        <a
          href={APP_STORE_URL}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "#00926E", fontWeight: 700 }}
        >
          Download on the App Store
        </a>
      </nav>
      <HomeLanding />
    </>
  );
}
