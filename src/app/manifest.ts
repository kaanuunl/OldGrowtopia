import type { MetadataRoute } from "next";

/**
 * App definition for "add to home screen" on a phone.
 *
 * Most players visit the site from a phone; without this file the shortcut
 * was added with a nameless browser icon.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OldGrowtopia",
    short_name: "OldGT",
    description: "The old Growtopia feeling with a modern panel.",
    start_url: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#3f8023",
    /*
     * The home-screen icon is the OldGrowtopia logo (the one at the top left of the site).
     */
    icons: [
      { src: "/brand/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png?v=2", sizes: "512x512", type: "image/png" },
    ],
  };
}
