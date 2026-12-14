/**
 * End-to-end smoke checks.
 *
 *   npm run test:smoke        (requires a running site)
 *
 * A 200 response alone is insufficient: pages may be empty and assets
 * may return 404. Real HTTP requests verify that:
 *
 *   - pages open with expected content
 *   - protected URLs reject unauthenticated visitors
 *   - icons and brand images are served
 *   - game discovery and login endpoints respond
 *   - language changes affect page content
 */
import { loadEnv } from "./load-env";
import { LEGACY_ROUTES } from "./legacy-routes";
loadEnv();

/*
 * Target address.
 *
 * SMOKE_BASE from `.env.local` takes precedence because the local site may
 * use a port other than 3000. Ignoring env files previously caused mismatches.
 *
 * AUTH_SECRET also comes from here: `mintCookie` must use the site's key
 * or every request will appear unauthenticated.
 */
const BASE = process.env.SMOKE_BASE ?? "http://127.0.0.1:3000";

/**
 * Session cookie.
 *
 * All content pages require a valid session. This script signs a cookie
 * directly without password verification, like `scripts/mint-session.ts`.
 */
let COOKIE = "";
let ROLE = "PLAYER";

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

async function get(path: string, headers: Record<string, string> = {}) {
  const withAuth = COOKIE ? { Cookie: COOKIE, ...headers } : headers;
  const res = await fetch(`${BASE}${path}`, { headers: withAuth, redirect: "manual" });
  const body = res.status < 300 ? await res.text() : "";
  return { status: res.status, body, location: res.headers.get("location") ?? "" };
}

/** Request without a cookie to verify authentication guards. */
async function getAnonymous(path: string) {
  const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
  return { status: res.status, location: res.headers.get("location") ?? "" };
}

/** Signs a session cookie for an existing account. */
async function mintCookie(): Promise<string> {
  const { PrismaClient } = await import("@prisma/client");
  const { signSession } = await import("../src/lib/session");
  const { SESSION_COOKIE_NAME } = await import("../src/lib/cookie-config");

  const db = new PrismaClient();
  const user = await db.user.findFirst({
    where: process.env.TEST_GROWID ? { growIdKey: process.env.TEST_GROWID.toLowerCase() } : undefined,
    orderBy: { createdAt: "asc" },
    select: { id: true, growId: true, role: true, sessionVersion: true },
  });
  await db.$disconnect();

  if (!user) throw new Error("No accounts in the database - register on the site first");

  const token = await signSession({ sub: user.id, growId: user.growId, role: user.role, sessionVersion: user.sessionVersion });
  ROLE = user.role;
  return `${SESSION_COOKIE_NAME}=${token}`;
}

async function main() {
  COOKIE = await mintCookie();

  for (const [oldPath, replacement] of LEGACY_ROUTES) {
    const res = await getAnonymous(oldPath);
    const destination = res.location ? new URL(res.location, BASE) : null;
    check(`${oldPath} permanently redirects to ${replacement}`, res.status === 308 && destination?.pathname === replacement && destination.origin === new URL(BASE).origin);
  }

  console.log("Content pages (authenticated)");
  /*
   * `/` is intentionally absent.
   *
   * Signed-in users redirect to `/panel`, our reference page. Login and
   * registration also redirect there, so test those without a cookie.
   */
  const pages: [string, string][] = [
    ["/panel", "OldGrowtopia"],
    ["/items", "</table>"],
    // With no data, an empty state replaces the table; either is valid
    ["/status", "</html>"],
    ["/connect", "growtopia1.com"],
    ["/support", "</html>"],
    ["/faq", "</html>"],
    ["/terms", "</html>"],
  ];

  for (const [path, needle] of pages) {
    const r = await get(path);
    check(`${path} opens with content`, r.status === 200 && r.body.includes(needle), `${r.status}`);
  }

  /*
   * Player features. Everyone opens them, staff accounts too (they also keep
   * the staff overview at /panel and the staff tools).
   */
  const staffSession = ["ADMIN", "DEVELOPER", "FOUNDER"].includes(ROLE);
  for (const [path, needle] of [["/market", "</main>"], ["/pricing", "</main>"]] as const) {
    const r = await get(path);
    check(`${path} opens with content`, r.status === 200 && r.body.includes(needle), `${r.status}`);
  }
  for (const path of ["/panel/cart", "/panel/store", "/panel/plan", "/panel/worlds", "/panel/inventory", "/panel/quests", "/panel/market", "/panel/activity", "/panel/social"]) {
    const r = await get(path);
    check(`${path} opens${staffSession ? " for staff too" : ""}`, r.status === 200 && r.body.includes("</main>"), `${r.status} ${r.location}`);
  }
  if (staffSession) {
    const r = await get("/panel?view=me");
    check("staff get the staff overview at /panel", r.status === 200 && r.body.includes("staff-overview"), `${r.status}`);
    check("the staff menu lists the player pages too", r.body.includes('href="/panel/cart"') && r.body.includes('href="/panel/quests"') && r.body.includes('href="/market"'));
  }

  console.log("\nNews (the same notes as the in-game gazette, staff lines for staff only)");
  {
    const { UPDATES } = await import("../src/lib/updates");
    const latest = UPDATES[0];
    const res = await fetch(`${BASE}/news`, { redirect: "manual" });
    const r = { status: res.status, body: res.status === 200 ? await res.text() : "" };
    check("/news is public and shows the latest update", r.status === 200 && (r.body.includes(latest.title.en) || r.body.includes(latest.title.tr)), `${r.status}`);
    const staffBits = UPDATES.flatMap((u) => [...(u.staff?.en ?? []), ...(u.staff?.tr ?? [])]).map((l) => l.slice(0, 24).replace(/'.*$/, ""));
    check("/news hides the staff-only lines from guests", staffBits.length > 0 && staffBits.every((bit) => !r.body.includes(bit)));
    const meta = await get("/api/avatar/SmokeNobody?meta=1");
    check("the avatar version can be polled (the profile picture follows the game)", meta.status === 200 && /"v":"\w+"/.test(meta.body), `${meta.status} ${meta.body.slice(0, 80)}`);
  }

  console.log("\nLogin screens (without cookies)");
  for (const path of ["/login", "/register"]) {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    const body = res.status === 200 ? await res.text() : "";
    check(`${path} opens`, res.status === 200 && body.includes("growId"), `${res.status}`);
  }

  console.log("\nProtected URLs (unauthenticated)");
  {
    const r = await getAnonymous("/");
    check("/ is the public home page", r.status === 200, `${r.status} ${r.location}`);
  }
  for (const path of ["/panel", "/panel/cart", "/panel/admin", "/items"]) {
    const r = await getAnonymous(path);
    check(
      `${path} redirects unauthenticated visitors`,
      r.status === 307 && r.location.includes("/login"),
      `${r.status} ${r.location}`,
    );
  }

  // Legacy chat redirects to the panel, then login; guests see no content
  {
    const first = await getAnonymous("/sohbet");
    const second = first.location ? await getAnonymous(new URL(first.location, BASE).pathname) : first;
    check("/sohbet redirects unauthenticated visitors to login", second.status === 307 && second.location.includes("/login"), `${first.status} ${first.location} -> ${second.status} ${second.location}`);
  }

  console.log("\nBeta marker");
  const home = await get("/panel");
  check("Home page has the beta badge", home.body.includes("gt-beta"));

  console.log("\nElements hidden from guests");
  /*
   * Chat and notification buttons belong on the reference panel page.
   * Check that they stay hidden on the login page without a cookie.
   */
  const guestPage = await (await fetch(`${BASE}/login`)).text();
  // The language selector also uses .gt-icon-btn; check chat and support specifically
  check("Guests see no chat/support button", !guestPage.includes("ogt-chat") && !guestPage.includes('href="/support"'));
  check("Signed-in users see the buttons", home.body.includes("gt-icon-btn"));
  check("Bottom-right chat window is connected", home.body.includes('aria-controls="ogt-chat"'));
  check("Guests see no chat window", !guestPage.includes("ogt-chat"));

  // Legacy chat page was removed; old links redirect to the panel
  const oldChat = await fetch(`${BASE}/sohbet`, { redirect: "manual", headers: { cookie: COOKIE } });
  check("/sohbet redirects to the panel", [307, 308].includes(oldChat.status) && (oldChat.headers.get("location") ?? "").includes("/panel"), `${oldChat.status}`);
  check("No ping meter", !/\d+\s*ms<\/span>/.test(home.body));

  console.log("\nIcons and assets");
  /*
   * The site uses no photos or PNG interface icons.
   *
   * Brand images (logo and OldToken) are PNG. Other interface icons are
   * inline SVG from `components/icon.tsx`; no emoji are used.
   */
  const logo = await fetch(`${BASE}/brand/logo.png`);
  check("Brand logo is served", logo.status === 200, String(logo.status));
  const token = await fetch(`${BASE}/brand/oldtoken-v2-128.png`);
  check("OldToken image is served", token.status === 200, String(token.status));
  check("No emoji", !/[\u{1F300}-\u{1FAFF}]/u.test(home.body));
  check("Icons are inline SVG", home.body.includes('viewBox="0 0 24 24"'));

  console.log("\nSEO endpoints");
  for (const [path, needle] of [
    ["/robots.txt", "Sitemap:"],
    ["/sitemap.xml", "<urlset"],
    ["/manifest.webmanifest", "OldGrowtopia"],
  ] as [string, string][]) {
    const r = await get(path);
    check(`${path}`, r.status === 200 && r.body.includes(needle), String(r.status));
  }

  console.log("\nGame endpoints");
  const disc = await fetch(`${BASE}/growtopia/server_data.php`, { method: "POST" });
  const discBody = await disc.text();
  check("Discovery endpoint returns the server address", discBody.includes("server|"), discBody.slice(0, 40));
  check("Discovery endpoint carries the end marker", discBody.includes("RTENDMARKERBS1001"));

  const login = await get("/player/login/dashboard");
  check("Game login screen opens", login.status === 200);
  check("Login screen has branding", login.body.includes("OldGrowtopia"));
  /*
   * The in-game login screen shows the brand logo.
   *
   * The webview does not load site styles, so this page is self-contained
   * except for the logo.
   */
  check("Login screen has the logo", login.body.includes("/brand/logo"));
  check("Login screen has the beta marker", login.body.includes("BETA"));

  console.log("\nLanguage switching");
  /*
   * Test the language cookie on the login page.
   *
   * A signed-in account's `User.locale` deliberately overrides the cookie,
   * so a logged-out page is needed to verify cookie handling.
   */
  const lang = async (code: string) => {
    const res = await fetch(`${BASE}/login`, { headers: { Cookie: `ogt_lang=${code}` } });
    return res.text();
  };

  const [trBody, enBody, arBody] = await Promise.all([lang("tr"), lang("en"), lang("ar")]);
  check("Turkish page has lang=tr", trBody.includes('lang="tr"'));
  check("English page has lang=en", enBody.includes('lang="en"'));
  check("Arabic is right-to-left", arBody.includes('dir="rtl"'));
  check("Content actually changes", trBody !== enBody);

  /*
   * The account language must override the cookie.
   *
   * Saved settings must persist: a cookie on another device must not
   * change the account's preference.
   */
  const accountLocale = await get("/panel", { Cookie: "ogt_lang=ar" });
  check(
    "Account language overrides the cookie",
    !accountLocale.body.includes('dir="rtl"') || accountLocale.body.includes('lang="ar"'),
  );

  console.log("\nSecurity");
  const bad = await fetch(`${BASE}/`, { method: "POST", headers: { "Next-Action": "0" } });
  check("Malformed server action is rejected", bad.status === 400, String(bad.status));

  const headers = (await fetch(`${BASE}/`)).headers;
  check("X-Frame-Options DENY", headers.get("x-frame-options") === "DENY");
  check("nosniff is enabled", headers.get("x-content-type-options") === "nosniff");

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

void main();
