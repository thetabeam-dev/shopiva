export const SITE_ORIGIN = "https://www.deedyte.com";

/** Core product vision — use in page H1s and brand messaging */
export const SITE_VISION = "Making Commerce Safe For Everyone";

/**
 * Branded pages we want Google to show as sitelinks under the "DeeDyte" result.
 * Category listing URLs must never appear here or in the main sitemap.
 */
export const PRIMARY_SITELINKS = [
  {
    title: "Download DeeDyte",
    path: "/download",
    description:
      "Get DeeDyte on Google Play for Android and the App Store for iOS.",
  },
  {
    title: "Partner With DeeDyte",
    path: "/partner",
    description:
      "Open a shop, list products, and sell to buyers with protected payouts.",
  },
  {
    title: "DeeDyte Blog",
    path: "/blogs",
    description:
      "Guides and updates on safer shopping and selling in Nigeria.",
  },
  {
    title: "Pricing",
    path: "/pricing",
    description:
      "Start free, then choose a plan that grows with your shop.",
  },
];

/**
 * Legal and support pages. Included in sitelinks, sitemap, and the footer.
 */
export const LEGAL_AND_DOC_LINKS = [
  {
    title: "Privacy Policy",
    path: "/privacy-policy",
    description:
      "How DeeDyte collects, uses, and protects personal information for customers and vendors.",
  },
  {
    title: "Terms of Use",
    path: "/terms-of-use",
    description:
      "The rules for using DeeDyte’s website, mobile apps, and marketplace as a buyer or seller.",
  },
  {
    title: "How to Use",
    path: "/how-it-works",
    description:
      "How to use DeeDyte: explore shops, chat with vendors, and pay with escrow protection.",
  },
  {
    title: "Legal",
    path: "/legal",
    description:
      "DeeDyte legal documents, including privacy, terms, how to use the marketplace, and contact.",
  },
  {
    title: "Contact Us",
    path: "/contact",
    description:
      "Contact DeeDyte for privacy requests, support, and general inquiries.",
  },
];

/** Pages we want as Google sitelinks (never category pages). */
export function sitelinkSections() {
  const seen = new Set();
  return [...PRIMARY_SITELINKS, ...LEGAL_AND_DOC_LINKS].filter((link) => {
    if (seen.has(link.path)) return false;
    seen.add(link.path);
    return true;
  });
}

/** Company contact details (footer, contact page) */
export const COMPANY_EMAIL = "admin@deedyte.com";
export const COMPANY_PHONE_DISPLAY = "+234 9125636960";
export const COMPANY_PHONE_TEL = "+2349125636960";

export const APP_STORE_URL = "https://apps.apple.com/app/id6792328397";
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.thetabeam.shopiva";

export const SOCIAL_PROFILE_URLS = [
  "https://www.facebook.com/profile.php?id=61566898641430",
  "https://x.com/Deedyte_shop",
  "https://www.youtube.com/@deedyte",
  "https://whatsapp.com/channel/0029VacobY6LY6d7M19cx90O",
  "https://www.tiktok.com/@deedyte_app",
  "https://www.linkedin.com/company/146975472/",
  PLAY_STORE_URL,
  APP_STORE_URL,
];

export const ORGANIZATION_LOGO =
  "https://www.deedyte.com/api/logo";

export function absoluteUrl(path) {
  if (!path || path === "/") return `${SITE_ORIGIN}/`;
  return `${SITE_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Shared Open Graph helpers for sitelink pages. */
export function pageMetadata({ title, description, path }) {
  const url = absoluteUrl(path);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: "DeeDyte",
      locale: "en_NG",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}
