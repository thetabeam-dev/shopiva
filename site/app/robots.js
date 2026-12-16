const SITE = "https://www.deedyte.com";

export default function robots() {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/account/delete"],
      disallow: [
        "/api/",
        "/auth/",
        "/account/",
        "/user-profile",
        "/entrepreneur/",
        "/whatsapp/",
        "/dashboard/",
        "/activities/",
        "/store/cart",
        "/store/checkouts",
        "/store/orders",
        "/store/inbox",
        "/store/disputes",
      ],
    },
    sitemap: [`${SITE}/sitemap.xml`, `${SITE}/product-sitemap.xml`],
    host: SITE,
  };
}
