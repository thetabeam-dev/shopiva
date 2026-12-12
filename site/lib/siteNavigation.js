export const SITE_ORIGIN = "https://www.deedyte.com";

/** Core product vision — use in page H1s and brand messaging */
export const SITE_VISION = "Making Commerce Safe For Everyone";

/**
 * Legal and informational pages we want Google to show as sitelinks
 * under the brand result (instead of category pages).
 */
export const LEGAL_AND_DOC_LINKS = [
  { title: "Privacy Policy", path: "/privacy-policy" },
  { title: "Legal", path: "/legal" },
  { title: "How It Works", path: "/how-it-works" },
  { title: "Terms of Use", path: "/terms-of-use" },
  { title: "Contact Us", path: "/contact" },
];

/** Primary pages we want Google to show as sitelinks. */
export const PRIMARY_SITELINKS = [...LEGAL_AND_DOC_LINKS];

/** Pages we want as Google sitelinks. */
export function sitelinkSections() {
  return [...PRIMARY_SITELINKS];
}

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
