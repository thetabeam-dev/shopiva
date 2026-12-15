import {
  APP_STORE_URL,
  ORGANIZATION_LOGO,
  PLAY_STORE_URL,
  SITE_ORIGIN,
  SOCIAL_PROFILE_URLS,
  absoluteUrl,
  sitelinkSections,
} from "./siteNavigation";

export async function buildSearchAppearanceSchema() {
  const organizationId = `${SITE_ORIGIN}/#organization`;
  const websiteId = `${SITE_ORIGIN}/#website`;
  const sitelinks = sitelinkSections();

  const organization = {
    "@type": "OnlineStore",
    "@id": organizationId,
    name: "DeeDyte",
    alternateName: "DeeDyte Nigeria",
    url: `${SITE_ORIGIN}/`,
    logo: {
      "@type": "ImageObject",
      url: ORGANIZATION_LOGO,
    },
    founder: {
      "@type": "Person",
      name: "Akpulu Fabian",
    },
    employee: {
      "@type": "Person",
      "@id": `${SITE_ORIGIN}/#ceo`,
      name: "Akpulu Fabian",
      jobTitle: "Chief Executive Officer",
    },
    foundingDate: "2026",
    legalName: "THETABEAM",
    telephone: "+2349125636960",
    image: ORGANIZATION_LOGO,
    description:
      "DeeDyte is a Nigerian online marketplace designed to make buying and selling safer, more secure, and more trustworthy for everyone.",
    email: "admin@deedyte.com",
    areaServed: {
      "@type": "Country",
      name: "Nigeria",
    },
    address: {
      "@type": "PostalAddress",
      addressCountry: "NG",
    },
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: "admin@deedyte.com",
      url: absoluteUrl("/contact"),
      areaServed: "NG",
      availableLanguage: ["en"],
    },
    sameAs: SOCIAL_PROFILE_URLS,
  };

  // Google SoftwareApplication rich results require offers + aggregateRating|review.
  // Only emit app nodes when we have a real marketplace rating.
  const softwareApplications =
    [
      {
        "@type": "SoftwareApplication",
        name: "DeeDyte",
        operatingSystem: "iOS",
        applicationCategory: "ShoppingApplication",
        url: APP_STORE_URL,
        installUrl: APP_STORE_URL,
        downloadUrl: APP_STORE_URL,
        publisher: { "@id": organizationId },
        offers: {
          "@type": "Offer",
          price: 0,
          priceCurrency: "NGN",
        }
      },
      {
        "@type": "SoftwareApplication",
        name: "DeeDyte",
        operatingSystem: "ANDROID",
        applicationCategory: "ShoppingApplication",
        url: PLAY_STORE_URL,
        installUrl: PLAY_STORE_URL,
        downloadUrl: PLAY_STORE_URL,
        publisher: { "@id": organizationId },
        offers: {
          "@type": "Offer",
          price: 0,
          priceCurrency: "NGN",
        }
      },
    ];

  return {
    "@context": "https://schema.org",
    "@graph": [
      organization,
      {
        "@type": "WebSite",
        "@id": websiteId,
        name: "DeeDyte",
        url: `${SITE_ORIGIN}/`,
        publisher: { "@id": organizationId },
        inLanguage: "en-NG",
        description:
          "DeeDyte — Making Commerce Safe For Everyone. Nigerian marketplace app for safer buying and selling with escrow protection. Available on Google Play and the App Store.",
        hasPart: sitelinks.map((link, index) => ({
          "@type": "WebPage",
          "@id": `${absoluteUrl(link.path)}#webpage`,
          name: link.title,
          description: link.description,
          url: absoluteUrl(link.path),
          position: index + 1,
          isPartOf: { "@id": websiteId },
        })),
      },
      ...sitelinks.map((link, index) => ({
        "@type": "SiteNavigationElement",
        position: index + 1,
        name: link.title,
        description: link.description,
        url: absoluteUrl(link.path),
      })),
      ...softwareApplications,
    ]
  };
}
