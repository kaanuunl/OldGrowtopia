import type { MetadataRoute } from "next";

/**
 * Tells search engines which sections may be crawled.
 *
 * The panel, the login flow and the endpoints used by the game client are
 * closed: they are either personal or meaningless to a crawler. Public pages
 * are open.
 */
/*
 * Generated at request time: if it stayed static, SITE_URL would be frozen from
 * the BUILD environment, so the value from the machine that built it would be
 * written instead of the address the server runs on.
 */
export const dynamic = "force-dynamic";

const SITE = process.env.SITE_URL ?? "https://oldgrowtopia.com";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/panel", "/panel/", "/login", "/register", "/player/", "/growtopia/", "/api/"],
    },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
