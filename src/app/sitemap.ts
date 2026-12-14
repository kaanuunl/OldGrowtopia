import type { MetadataRoute } from "next";

/**
 * List of public pages: only what a guest can open (everything else
 * redirects to the login screen, see middleware.ts).
 */
/*
 * Generated at request time: if it stayed static, SITE_URL would be frozen from
 * the BUILD environment, so the value from the machine that built it would be
 * written instead of the address the server runs on.
 */
export const dynamic = "force-dynamic";

const SITE = process.env.SITE_URL ?? "https://oldgrowtopia.com";

const PAGES: { path: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" }[] = [
  { path: "/", priority: 1, changeFrequency: "daily" },
  { path: "/terms", priority: 0.3, changeFrequency: "monthly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  return PAGES.map((page) => ({
    url: `${SITE}${page.path}`,
    lastModified: now,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
