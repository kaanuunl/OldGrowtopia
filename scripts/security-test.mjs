/**
 * Security tests using real requests against a running server.
 *
 *   npm run test:security
 *   npm run test:security -- http://localhost:3111
 *
 * Runs through `tsx` (see package.json), sharing the other tests' env
 * loader so SITE_URL from `.env.local` applies here too.
 */
import { loadEnv } from "./load-env";
import { LEGACY_ROUTES } from "./legacy-routes";
loadEnv();

// Production uses port 80 for game-client discovery requests.
// Local runs use SITE_URL from `.env.local`.
const BASE = process.argv[2] || process.env.SITE_URL || "http://localhost";

let pass = 0;
let fail = 0;

function check(name, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`  [PASS] ${name}`);
  } else {
    fail++;
    console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`);
  }
}

async function get(path, opts = {}) {
  return fetch(`${BASE}${path}`, { redirect: "manual", ...opts });
}

console.log(`Security test: ${BASE}\n`);

for (const [oldPath, replacement] of LEGACY_ROUTES) {
  const res = await get(oldPath);
  const location = res.headers.get("location");
  const destination = location ? new URL(location, BASE) : null;
  check(`${oldPath} permanently redirects to ${replacement}`, res.status === 308 && destination?.pathname === replacement && destination.origin === new URL(BASE).origin);
}

/* ---------------------------------------------------------- Headers */
console.log("Security headers");
{
  const res = await get("/");
  const h = res.headers;
  check("Content-Security-Policy is present", Boolean(h.get("content-security-policy")));
  check("CSP frame-ancestors 'none'", (h.get("content-security-policy") ?? "").includes("frame-ancestors 'none'"));
  check("CSP object-src 'none'", (h.get("content-security-policy") ?? "").includes("object-src 'none'"));
  check("X-Frame-Options DENY", h.get("x-frame-options") === "DENY");
  check("X-Content-Type-Options nosniff", h.get("x-content-type-options") === "nosniff");
  check("Referrer-Policy is configured", Boolean(h.get("referrer-policy")));
  check("Permissions-Policy is configured", Boolean(h.get("permissions-policy")));
  // Send HSTS only over HTTPS: sending it over plain HTTP would force
  // the browser to use HTTPS and make the site unreachable. next.config.ts
  // adds it when SECURE_COOKIES is enabled; this test follows that rule.
  const httpsMode = process.env.SECURE_COOKIES === "true";
  check(
    httpsMode ? "HSTS is configured (HTTPS mode)" : "HSTS is disabled in plain HTTP mode",
    httpsMode ? Boolean(h.get("strict-transport-security")) : !h.get("strict-transport-security"),
  );
  check("X-Powered-By is hidden", !h.get("x-powered-by"), h.get("x-powered-by") ?? "");
}

/* ------------------------------------------------------ Authorization */
console.log("\nAuthorization");
{
  /*
   * Everything except the home page requires authentication.
   *
   * Previously only /panel was protected; the catalog, market, chat,
   * and status pages were public. All content pages now require a session;
   * the home page is the one public door (Create GrowID / Log in).
   */
  const home = await get("/");
  const homeBody = home.status === 200 ? await home.text() : "";
  check("/ is the public home page", home.status === 200, `status ${home.status}`);
  check("home page links to register and login", homeBody.includes('href="/register"') && homeBody.includes('href="/login"'));
  check("home page shows no account data to guests", !/sessionVersion|passwordHash|growIdKey|emailKey/.test(homeBody));

  const guarded = [
    "/panel",
    "/panel/settings",
    "/panel/admin",
    "/panel/store",
    "/panel/notifications",
    "/panel/activity",
    "/items",
    "/market",
    "/sohbet",
    "/status",
    "/connect",
    "/support",
    "/pricing",
    "/faq",
  ];

  for (const path of guarded) {
    const res = await get(path);
    check(
      `${path} requires authentication`,
      res.status === 307 || res.status === 302,
      `status ${res.status}`,
    );
  }

  /*
   * These endpoints must stay public.
   *
   * The game client has no site cookie; protecting these endpoints would
   * make the game unreachable. Legal text must also remain accessible.
   */
  const open = [
    "/login",
    "/register",
    "/terms",
    "/growtopia/server_data.php",
    "/player/login/dashboard",
    "/cache/game/tiles_page1.rttex",
    "/api/ping",
    "/robots.txt",
  ];

  for (const path of open) {
    const res = await get(path);
    check(`${path} is public`, res.status === 200, `status ${res.status}`);
  }

  const verify = await get("/login/verify");
  check("/login/verify requires a pending login", verify.status === 307 || verify.status === 302);
}

/* --------------------------------------------------------- Session */
console.log("\nSession security");
{
  /*
   * An invalid token cannot open the panel.
   *
   * Authentication is required, so an unverifiable token must redirect
   * to login instead of returning 200.
   */
  const res = await get("/panel", { headers: { Cookie: "ogt_session=gecersiz.jwt.imzasi" } });
  check(
    "Invalid session token is rejected",
    res.status === 307 || res.status === 302,
    `status ${res.status}`,
  );
  check(
    "Rejected token redirects to login",
    (res.headers.get("location") ?? "").includes("/login"),
    res.headers.get("location") ?? "",
  );

  const panel = await get("/panel", { headers: { Cookie: "ogt_session=eyJhbGciOiJub25lIn0.eyJzdWIiOiJhZG1pbiJ9." } }); // gitleaks:allow (unsigned test token)
  check("alg=none token is rejected", panel.status === 307 || panel.status === 302, `status ${panel.status}`);
}

/* ------------------------------------------------------------- XSS */
console.log("\nInput handling");
{
  const payload = "<script>alert(1)</script>";
  /*
   * The catalog now requires authentication.
   *
   * Malicious input never reaches the application: every unauthenticated
   * query redirects to login. The response body must not echo the input.
   */
  const attacks = [
    ["XSS", `/items?q=${encodeURIComponent(payload)}`],
    ["SQL", `/items?q=${encodeURIComponent("' OR 1=1--")}`],
    ["negative page", "/items?page=-5"],
    ["huge page number", "/items?page=999999999"],
    ["path traversal", "/items?q=" + encodeURIComponent("../../etc/passwd")],
  ];

  for (const [name, path] of attacks) {
    const res = await get(path);
    const body = await res.text();
    check(
      `${name} input does not reach the application`,
      res.status === 307 || res.status === 302,
      `status ${res.status}`,
    );
    check(`${name} response does not echo input`, !body.includes("<script>alert(1)</script>"));
  }

  /*
   * The login page is public and must not echo malicious input either.
   * The `next` parameter is used for redirection.
   */
  const echo = await get(`/login?next=${encodeURIComponent(payload)}`);
  const echoBody = await echo.text();
  check("Login page does not interpret input as HTML", !echoBody.includes("<script>alert(1)</script>"));
}

/* ------------------------------------------------- Information leakage */
console.log("\nInformation leakage");
{
  const res = await get("/api/status");
  const body = await res.text();
  check("Status endpoint exposes no secrets", !/secret|password|smtp|encryption/i.test(body));

  const res2 = await get("/yok-boyle-sayfa");
  const body2 = await res2.text();
  check("404 page exposes no stack trace", !body2.includes("at Object.") && !body2.includes("node_modules"));

  /*
   * Sensitive files must not be served.
   *
   * Both 404 and 307 are acceptable: neither exposes content. The response
   * must not return 200 or contain the file's contents.
   */
  for (const path of ["/.env", "/prisma/dev.db", "/.git/config", "/package.json", "/.cache/missing.json"]) {
    const r = await get(path);
    const body = await r.text();
    check(`${path} is not publicly accessible`, r.status !== 200, `status ${r.status}`);
    check(
      `${path} contents do not leak`,
      !body.includes("AUTH_SECRET") && !body.includes("DATABASE_URL") && !body.includes("dependencies"),
    );
  }
}

/* ---------------------------------------------------- Rate limiting */
console.log("\nRate limiting (except the ping endpoint)");
{
  const results = [];
  for (let i = 0; i < 12; i++) {
    const r = await get("/api/ping");
    results.push(r.status);
  }
  check("Ping endpoint always responds", results.every((s) => s === 200));
}

/* -------------------------------------------------------- Result */
console.log(`\nResult: ${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
