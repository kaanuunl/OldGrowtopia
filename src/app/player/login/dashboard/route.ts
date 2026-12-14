import { NextResponse } from "next/server";
import { traceClientRequest } from "@/lib/client-request-trace";
import { db } from "@/lib/db";
import { clearGameOtpTicket, readGameOtpTicket } from "@/lib/game-otp";

/**
 * The login screen the game client opens.
 *
 * The modern Growtopia client does not draw the login box itself: it opens
 * this address in a webview. The flow (as in the GrowServer documentation):
 *
 *   1. The client POSTs here; the body holds `key|value` lines
 *      (game version, device id, etc.)
 *   2. We base64 that raw data and embed it in the page as `_token`
 *   3. The player fills in the form, the page POSTs to
 *      `/player/growid/login/validate` together with `_token`
 *   4. The validation endpoint returns the JSON the client expects
 *
 * The page looks like the website's login dialog (the soil panel with its
 * grass top, the green game button, Fredoka) and links to creating an
 * account and to "Forgot password?". Those open in the device's browser: the
 * client hands links with target="_blank" to the system browser (5.61 client,
 * openInBrowser), so the game's login screen stays where it is.
 *
 * A staff member whose e-mailed game login code is pending (game-otp.ts) gets
 * the code form instead of GrowID and password.
 *
 * Everything but the logo, the font and two 32px tiles is in the page: the
 * site's styles and cookies may not exist inside the webview.
 */

export const dynamic = "force-dynamic";

const SITE = process.env.PUBLIC_SITE_URL ?? "https://oldgrowtopia.com";
const DEBUG = process.env.GAME_DEBUG === "1";

/** Turns the raw data the client sent into a token. */
function toToken(raw: string) {
  return Buffer.from(raw, "utf8").toString("base64");
}

/** Escape values embedded in HTML - so the page does not break. */
function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const STYLE = `
  @font-face { font-family: "Fredoka"; src: url("${SITE}/fonts/Fredoka.woff2") format("woff2"); font-weight: 300 700; font-display: swap; }
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0; min-height: 100dvh;
    display: grid; place-items: center; padding: 10px;
    color: #fff6e6;
    background-color: #000;
    background-image: linear-gradient(#000000d9, #000000d9), url("${SITE}/items/dirt.png");
    background-size: auto, 32px 32px;
    font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .box { width: 100%; max-width: 280px; }
  .logo { display: block; width: 110px; height: auto; margin: 0 auto 8px; }
  .panel {
    background: linear-gradient(180deg, #45301f 0%, #3a2718 100%);
    border: 1px solid #7a5534; border-top-color: #2f6a1c; border-radius: 12px;
    box-shadow: inset 0 1px 0 #ffe9c41c, 0 2px 0 #0a060380;
    overflow: hidden;
  }
  .head {
    background: linear-gradient(180deg, #4f9a2d 0, #3f8023 40%, #3a7a20 100%);
    border-bottom: 2px solid #2f6a1c;
    padding: 7px 12px; text-align: center; color: #fff;
  }
  .head h1 { margin: 0; font: 700 16px/1.2 "Fredoka", ui-rounded, "Segoe UI", sans-serif; text-shadow: 0 1px 0 #0a060399; }
  .beta { display: inline-block; margin-left: 6px; padding: 0 5px; border: 1px solid #ffe48a66; border-radius: 5px; color: #ffe48a; font: 800 9px/1.6 -apple-system, "Segoe UI", sans-serif; letter-spacing: 0.1em; vertical-align: 2px; }
  form { padding: 10px 12px 12px; }
  label { display: block; margin: 0 0 3px; font-size: 11px; font-weight: 600; color: #f2e3c8; }
  .row + .row { margin-top: 8px; }
  input {
    width: 100%; height: 34px; padding: 6px 9px; font-size: 14px;
    background: #0b0b0b; color: #fff6e6;
    border: 1px solid #a07a52; border-radius: 8px;
    box-shadow: inset 0 2px 0 #0000003d; -webkit-appearance: none;
  }
  input:focus { outline: none; border-color: #86d94f; box-shadow: inset 0 2px 0 #0000003d, 0 0 0 2px #7ddc5540; }
  input.code { text-align: center; font: 600 18px/1 ui-monospace, Menlo, monospace; letter-spacing: 0.35em; }
  button {
    width: 100%; height: 36px; margin-top: 10px; padding: 0 12px;
    border: 0; border-radius: 10px; cursor: pointer;
    background: linear-gradient(180deg, #49b941, #2f9333); color: #fff;
    font: 600 15px/1 "Fredoka", ui-rounded, "Segoe UI", sans-serif;
    text-shadow: 0 1px 0 #134d18, 0 -1px 0 #134d18, 1px 0 0 #134d18, -1px 0 0 #134d18;
    box-shadow: inset 0 1px 0 #ffffff59, inset 0 -3px 0 #1c6421, 0 2px 0 #08040273;
  }
  button:active { transform: translateY(1px); box-shadow: inset 0 1px 0 #ffffff40, inset 0 -1px 0 #1c6421; }
  button:disabled { filter: grayscale(0.55) brightness(0.85); }
  .note { margin: 0 0 8px; font-size: 12px; color: #e2cfae; text-align: center; }
  .who { display: inline-block; padding: 1px 8px; border-radius: 999px; background: #0b0b0b; border: 1px solid #a07a52; font-weight: 700; color: #fff6e6; }
  .links { display: flex; justify-content: space-between; gap: 8px; margin-top: 8px; font-size: 11px; }
  .links a { color: #b6ec8a; text-decoration: none; font-weight: 600; }
  .links a.quiet { color: #cdb796; font-weight: 500; }
`;

function shell(title: string, subtitle: string, inner: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="icon" href="data:,">
<title>OldGrowtopia - ${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
  <div class="box">
    <img class="logo" src="${SITE}/brand/logo-640.png" alt="OldGrowtopia" width="110" height="47">
    <div class="panel">
      <div class="head" title="${escapeHtml(subtitle)}"><h1>${escapeHtml(title)}<span class="beta">BETA</span></h1></div>
      ${inner}
    </div>
  </div>
<script>
(function () {
  // Do NOT submit the form with JavaScript.
  //
  // The client watches the webview navigate to /player/growid/login/validate
  // and reads the response from there. If we send it with fetch(), the client
  // cannot see that transition; redirecting to an address we made up gives an
  // "invalid URL" error (-1002).
  //
  // So the form is POSTed the natural way. The script only locks the button
  // against a double submit, and keeps the client's device data for a reload
  // of this page (a GET has none of it).
  var form = document.getElementById("f");
  var button = document.getElementById("go");
  var data = document.getElementById("_token");
  try {
    if (data.value) sessionStorage.setItem("ogt_client", data.value);
    else data.value = sessionStorage.getItem("ogt_client") || "";
  } catch (e) {}
  form.addEventListener("submit", function () {
    button.disabled = true;
    button.textContent = "Logging in...";
  });
})();
</script>
</body>
</html>`;
}

/** GrowID and password; the links open the website in the device's browser. */
function loginPage(token: string) {
  return shell("Log in", "with your GrowID", `
      <form id="f" method="POST" action="/player/growid/login/validate" autocomplete="on">
        <input type="hidden" name="_token" id="_token" value="${escapeHtml(token)}">
        <div class="row">
          <label for="growId">GrowID</label>
          <input id="growId" name="growId" required maxlength="18" autocomplete="username"
                 autocapitalize="none" autocorrect="off" spellcheck="false">
        </div>
        <div class="row">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" required autocomplete="current-password">
        </div>
        <button id="go" type="submit">Log in</button>
        <div class="links">
          <a href="${SITE}/register" target="_blank" rel="noopener">Create account</a>
          <a class="quiet" href="${SITE}/forgot" target="_blank" rel="noopener">Forgot password?</a>
        </div>
      </form>`);
}

/** The staff login code (game-otp.ts): only the code, the ticket cookie names the account. */
function codePage(token: string, growId: string) {
  return shell("Login code", "staff two-step login", `
      <form id="f" method="POST" action="/player/growid/login/validate" autocomplete="off">
        <input type="hidden" name="_token" id="_token" value="${escapeHtml(token)}">
        <p class="note"><span class="who">${escapeHtml(growId)}</span><br>Type the 6-digit code we e-mailed you. It works for 10 minutes.</p>
        <div class="row">
          <label for="code">Code</label>
          <input id="code" class="code" name="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="000000" autofocus>
        </div>
        <button id="go" type="submit">Log in</button>
        <div class="links">
          <a class="quiet" href="/player/login/dashboard?cancel=1">Use another account</a>
        </div>
      </form>`);
}

function respond(html: string) {
  const body = Buffer.from(html, "utf8");

  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // The length is declared explicitly for simple HTTP readers
      "Content-Length": String(body.length),
      // no-transform: Cloudflare must not inject its analytics script; the Android client
      // aborts the login when any extra request of this page fails.
      "Cache-Control": "no-store, no-transform",
    },
  });
}

/** The page for this visit: the code form while a staff login code is pending, the login form otherwise. */
async function pageFor(token: string, cancel: boolean) {
  if (cancel) {
    await clearGameOtpTicket();
    return loginPage(token);
  }
  const waiting = await readGameOtpTicket();
  if (waiting) {
    const user = await db.user.findUnique({ where: { id: waiting }, select: { growId: true } });
    if (user) return codePage(token, user.growId);
  }
  return loginPage(token);
}

export async function GET(request: Request) {
  traceClientRequest(request, "login-form-response", 200);
  const cancel = new URL(request.url).searchParams.get("cancel") === "1";
  return respond(await pageFor("", cancel));
}

export async function POST(request: Request) {
  traceClientRequest(request, "login-form-response", 200);
  let raw = "";
  try {
    raw = await request.text();
  } catch {
    raw = "";
  }

  if (DEBUG) {
    console.log(`[login] dashboard body (${raw.length} bytes): ${raw.slice(0, 400) || "(empty)"}`);
  }

  return respond(await pageFor(toToken(raw), false));
}
