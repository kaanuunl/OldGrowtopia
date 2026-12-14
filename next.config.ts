import type { NextConfig } from "next";

/**
 * Security headers.
 *
 * CSP: restricts script/style sources. Next.js emits inline styles and inline
 * bootstrap scripts, so style-src and script-src allow 'unsafe-inline';
 * 'unsafe-eval' (hot reload) is allowed only in development.
 */
const isDev = process.env.NODE_ENV !== "production";
// Opt-in for VPS builds: avoid disk cache and reduce peak memory/worker count.
const lowMemoryBuild = process.env.NEXT_LOW_MEMORY_BUILD === "1";

/**
 * Is the site really served over HTTPS?
 *
 * Until this flag is on, `upgrade-insecure-requests` and HSTS are not sent.
 * If sent, the browser upgrades all requests to HTTPS even on plain HTTP; if
 * nothing listens on 443, CSS and JS do not load and the page looks broken.
 * HSTS locks the domain to HTTPS permanently - the site becomes completely
 * unreachable. Set SECURE_COOKIES=true once the certificate is installed.
 */
const isHttps = String(process.env.SECURE_COOKIES ?? "").toLowerCase() === "true";

const csp = [
  "default-src 'self'",
  // Cloudflare Web Analytics: the edge injects its beacon into every page
  `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://cloudflareinsights.com",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  // Only if the site is really served over HTTPS
  ...(isHttps ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  // Do not let the browser put the page in a frame (clickjacking)
  { key: "X-Frame-Options", value: "DENY" },
  // MIME type guessing off (content sniffing)
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Do not leak the full URL on outgoing requests
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Unneeded browser permissions off
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  // Cross-origin subresources load without credentials (no `require-corp` breakage)
  { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
  // HSTS only makes sense when serving HTTPS. If sent over HTTP
  // the browser locks the domain to HTTPS and the site becomes unreachable.
  ...(isHttps
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Assets already ship at their display size; avoid decoding untrusted images
  // through a public optimisation endpoint.
  images: { unoptimized: true },
  serverExternalPackages: ["@prisma/client", "bcryptjs", "nodemailer"],

  /**
   * Folder of the build output - default `.next`.
   *
   * To try a production build while the development server is running, a
   * separate folder can be given:
   *
   *     $env:NEXT_DIST_DIR=".next-build"; npm run build
   *
   * If both share the same folder, the build deletes the files the dev server is
   * reading at that moment: the dev server is left in a state it does not recognise
   * and pages start returning 500. A separate folder keeps the two completely apart.
   */
  distDir: process.env.NEXT_DIST_DIR || ".next",

  // Do not leak server info, compress responses
  poweredByHeader: false,
  compress: true,

  webpack: lowMemoryBuild ? (config) => {
    config.cache = false;
    return config;
  } : undefined,

  experimental: {
    cpus: lowMemoryBuild ? 1 : undefined,
    webpackBuildWorker: lowMemoryBuild ? true : undefined,
    webpackMemoryOptimizations: lowMemoryBuild,
    optimizePackageImports: ["@/components", "@/lib"],
    // Accept server actions only from their own origin (CSRF)
    serverActions: {
      allowedOrigins: process.env.ALLOWED_ORIGINS?.split(",").map((s) => s.trim()) ?? undefined,
      /*
       * The payment image goes through here.
       *
       * The old 1 MB limit rejected most phone screenshots; validation in
       * `lib/receipt.ts` stays at 5 MB, and the allowance here leaves some room
       * above that for the form fields.
       */
      bodySizeLimit: "6mb",
    },
  },

  /*
   * The separate chat page was removed; chat lives in the window at the bottom
   * right of every page. Old bookmarks and links land on the panel.
   */
  async redirects() {
    return [
      { source: "/panel/yonetim/oldtoken/:path*", destination: "/panel/admin/payments/:path*", permanent: true },
      { source: "/panel/yonetim/supheli/:path*", destination: "/panel/admin/security/:path*", permanent: true },
      { source: "/panel/yonetim/kritik/:path*", destination: "/panel/admin/audit/:path*", permanent: true },
      { source: "/panel/yonetim/yayin/:path*", destination: "/panel", permanent: true },
      { source: "/panel/yonetim/:path*", destination: "/panel/admin/:path*", permanent: true },
      { source: "/panel/ayarlar/:path*", destination: "/panel/settings/:path*", permanent: true },
      { source: "/panel/bildirimler/:path*", destination: "/panel/notifications/:path*", permanent: true },
      { source: "/panel/canta/:path*", destination: "/panel/inventory/:path*", permanent: true },
      { source: "/panel/dunyalar/:path*", destination: "/panel/worlds/:path*", permanent: true },
      { source: "/panel/gecmis/:path*", destination: "/panel/activity/:path*", permanent: true },
      { source: "/panel/magaza/:path*", destination: "/panel/store/:path*", permanent: true },
      { source: "/panel/sepet/:path*", destination: "/panel/cart/:path*", permanent: true },
      { source: "/panel/sosyal/:path*", destination: "/panel/social/:path*", permanent: true },
      { source: "/giris/dogrula/:path*", destination: "/login/verify/:path*", permanent: true },
      { source: "/giris/:path*", destination: "/login/:path*", permanent: true },
      { source: "/kayit/:path*", destination: "/register/:path*", permanent: true },
      { source: "/kosullar/:path*", destination: "/terms/:path*", permanent: true },
      { source: "/destek/:path*", destination: "/support/:path*", permanent: true },
      { source: "/durum/:path*", destination: "/status/:path*", permanent: true },
      { source: "/baglan/:path*", destination: "/connect/:path*", permanent: true },
      { source: "/esyalar/:path*", destination: "/items/:path*", permanent: true },
      { source: "/fiyatlar/:path*", destination: "/pricing/:path*", permanent: true },
      { source: "/sss/:path*", destination: "/faq/:path*", permanent: true },
      { source: "/api/dekont/:path*", destination: "/api/receipts/:path*", permanent: true },
      { source: "/sohbet", destination: "/panel", permanent: false },
    ];
  },

  async headers() {
    return [
      {
        // Endpoints the game client reads: browser security headers
        // are useless here and, what is more, strain simple HTTP readers.
        source: "/growtopia/:path*",
        headers: [{ key: "X-Content-Type-Options", value: "nosniff" }],
      },
      {
        /*
         * The general rule leaves /growtopia OUT.
         *
         * Next does not stop at the first matching header rule: every matching rule
         * is applied and the loop continues. The exemption above therefore exempted
         * nothing - the discovery response went out with CSP, COOP, CORP and the
         * others, ~500 extra bytes. The client's HTTP reader is simple; send it
         * only what is needed.
         */
        source: "/((?!growtopia/).*)",
        headers: securityHeaders,
      },
      {
        // Item sprites and brand images never change - long-lived cache
        source: "/:dir(items|brand)/:file(.*\\.(?:png|webp|jpg|jpeg|svg))",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
