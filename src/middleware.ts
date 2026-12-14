import { NextResponse, type NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/session-token";
import { traceClientRequest } from "@/lib/client-request-trace";

// The session cookie is `__Host-ogt_session` over HTTPS and `ogt_session` over HTTP (see cookie-config)
const SESSION_COOKIES = ["__Host-ogt_session", "ogt_session"];

/**
 * Paths that do NOT require login.
 *
 * The site is now fully closed: every page outside this list needs a session.
 * Each entry is either the login flow itself or an endpoint called by the
 * GAME CLIENT - the client carries no site cookie, so closing them would make
 * the game completely unreachable.
 */
const PUBLIC_EXACT = new Set([
  // The home page (what the server is, live numbers, Create GrowID / Log in)
  "/",

  // Login flow
  "/login",
  "/register",
  "/login/verify",
  "/forgot",
  "/register/verify",
  "/forgot/verify",

  // Legal texts - cannot be forced behind login; the login page links to them too
  "/terms",

  // The update notes (the same as the in-game gazette); staff-only lines need a staff session
  "/news",
  "/api/gazette-icon",

  // Search engines and browsers
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",

  // Latency measurement; used by the status box and the login screen
  "/api/ping",
  "/api/cron/minute",
  "/api/cron/bank",
  "/api/status",

  // Cookie banner choice and consented page counts: they work before login too
  "/api/consent",
  "/api/pv",
]);

/**
 * Public path prefixes.
 *
 * `/growtopia/...`   - the client's server discovery endpoint (server_data.php)
 * `/player/...`      - the in-game login screen and validation
 * `/cache/...`       - texture and sound files
 * `/api/config/...`  - ready-made client configuration files
 * `/api/discord/...` - the Discord bot's API: no session, every route checks
 *                      the bot's secret header and answers 404 without it
 * `/worlds/...`      - world pictures taken with /renderworld (public, as in
 *                      Growtopia; the game warns the owner first)
 * `/videos/...`      - the how-to-connect videos (also shared on Discord)
 */
const PUBLIC_PREFIX = ["/growtopia/", "/player/", "/cache/", "/api/config/", "/api/discord/", "/_next/", "/worlds/", "/videos/"];

/**
 * A valid server action id.
 *
 * Next.js generates this id as a hexadecimal digest. A browser never sends
 * anything else; values like "0", "action" or "x" only come from automated
 * scanners.
 */
const ACTION_ID = /^[0-9a-f]{6,}$/i;

/**
 * The one public address of the site. Sessions are host-only cookies, so
 * www.oldgrowtopia.com would keep separate logins; it redirects here. Only
 * this exact host: the game client's server_data.php arrives with the Host
 * www.growtopia1.com and must not move.
 */
const CANONICAL_HOST = "oldgrowtopia.com";

/** HTTPS requests (Cloudflare tunnel or TLS proxy) also tell the browser to stay on HTTPS. */
function secured(res: NextResponse, req: NextRequest) {
  const proto = (req.headers.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  if (proto === "https") res.headers.set("Strict-Transport-Security", "max-age=31536000");
  return res;
}

function isPublic(pathname: string) {
  if (PUBLIC_EXACT.has(pathname)) return true;
  return PUBLIC_PREFIX.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Full session contract (kind, issuer, audience, claims) - not just the
 * signature. A pending-OTP token or any other JWT signed with the same
 * secret must never pass this gate. The database checks (sessionVersion,
 * bans) happen in `getCurrentUser`, which every protected page calls.
 */
async function sessionOf(token: string | undefined) {
  if (!token) return null;
  return verifySessionToken(token);
}

/*
 * Staff accounts use every player feature too (cart, market, plans, quests,
 * OldToken, payouts, price votes) next to the staff tools: no page here is
 * closed by role. The staff pages check the role themselves.
 */

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  traceClientRequest(req, "arrived");

  if ((req.headers.get("host") ?? "").toLowerCase() === `www.${CANONICAL_HOST}`) {
    return secured(NextResponse.redirect(`https://${CANONICAL_HOST}${pathname}${search}`, 308), req);
  }

  /**
   * Turn a malformed `Next-Action` header away at the door.
   *
   * A browser bot kept sending "0", "1", "action", "x" several times a second,
   * each time causing an error inside the app: 731 lines of noise in a single
   * wave, with a risk of hiding real errors. If the header does not match the
   * format, the request never reaches the application.
   */
  const action = req.headers.get("next-action");
  if (action !== null && !ACTION_ID.test(action)) {
    return new NextResponse(null, { status: 400 });
  }

  /*
   * Public paths, including /login and /register, pass untouched.
   *
   * The auth pages redirect signed-in users to /panel themselves, after the
   * database check. Doing it here on the signature alone looped forever for
   * a session killed by a password change, ban or role change: /panel sent
   * the stale cookie to /login and /login sent it straight back.
   */
  if (isPublic(pathname)) return secured(NextResponse.next(), req);

  /*
   * The in-game head (a PNG) is public, so Discord can show it in the bot's
   * /profile card. Its `?meta=1` version poll stays behind the login.
   */
  if (pathname.startsWith("/api/avatar/") && !req.nextUrl.searchParams.has("meta")) return secured(NextResponse.next(), req);

  let session: Awaited<ReturnType<typeof sessionOf>> = null;
  for (const name of SESSION_COOKIES) {
    session = await sessionOf(req.cookies.get(name)?.value);
    if (session) break;
  }
  const authed = session !== null;

  /*
   * Everything that reaches this point is protected.
   *
   * We used to close only `/panel`; the item catalogue, market, chat, status
   * and the connection guide were open to everyone. Now the only things
   * visible on the site without logging in are the home page, the
   * login/register screens and the legal texts.
   */
  if (!authed) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return secured(NextResponse.redirect(url), req);
  }

  return secured(NextResponse.next(), req);
}

export const config = {
  /**
   * All requests pass through; only static files are left out.
   *
   * The action header check is needed on every path - the bot was probing the
   * home page too, not just the panel addresses.
   *
   * fonts/ is static too: the in-game login page loads Fredoka from there, and
   * the Android client aborts the login ("During login request error occurred")
   * when any file of that page fails - a redirect to /login included.
   *
   * flags/ (the language switcher on the public home page), store/ (store button pictures),
   * games/ (OldDice tiles) and apple-icon are static as well: guests were sent to /login for them.
   */
  matcher: ["/((?!_next/static|_next/image|brand/|items/|currency/|nav/|fonts/|flags/|store/|games/|icon|apple-icon|favicon).*)"],
};
