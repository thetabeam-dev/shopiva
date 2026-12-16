import {
  sitelinkSections,
  SITE_ORIGIN,
} from "../lib/siteNavigation";

/** Brand + sitelink pages only. Category URLs are intentionally omitted. */
const SITELINKS = sitelinkSections();

const STATIC_PATHS = Array.from(
  new Set(["/", ...SITELINKS.map((link) => link.path), "/vendors", "/explore"]),
);

function entry(path, lastModified = new Date(), priority = 0.6) {
  return {
    url: path === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`,
    lastModified,
    changeFrequency: path === "/" ? "daily" : "weekly",
    priority,
  };
}

export default async function sitemap() {
  return STATIC_PATHS.map((path) => {
    if (path === "/") return entry(path, new Date(), 1);
    if (SITELINKS.some((link) => link.path === path)) {
      return entry(path, new Date(), 0.9);
    }
    return entry(path, new Date(), 0.7);
  });
}
