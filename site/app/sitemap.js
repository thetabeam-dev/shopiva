import {
  PRIMARY_SITELINKS,
  SITE_ORIGIN,
} from "../lib/siteNavigation";

const STATIC_PATHS = Array.from(new Set([
  "/",
  ...PRIMARY_SITELINKS.map((link) => link.path),
]));

function entry(path, lastModified = new Date(), priority = 0.6) {
  return {
    url: path === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`,
    lastModified,
    changeFrequency: path === "/" ? "daily" : "weekly",
    priority,
  };
}

export default async function sitemap() {
  return STATIC_PATHS.map((path) =>
    entry(path, new Date(), path === "/" ? 1 : 0.8),
  );
}
