/** Temporary, opt-in login diagnostics. No body, query, headers, IP or identity. */
const until = Date.parse(process.env.GAME_LOGIN_TRACE_UNTIL ?? "");
const known = new Set([
  "/growtopia/server_data.php",
  "/player/login/dashboard",
  "/player/growid/checktoken",
  "/player/growid/validate/checktoken",
  "/player/growid/login/validate",
]);

export function traceClientRequest(request: Request, stage: string, status?: number) {
  if (!Number.isFinite(until) || Date.now() >= until) return;
  const pathname = new URL(request.url).pathname;
  if (!known.has(pathname) && !pathname.startsWith("/player/")) return;
  const method = ["GET", "POST", "HEAD", "OPTIONS"].includes(request.method) ? request.method : "OTHER";
  console.info("[DEBUG-login-20261008]", JSON.stringify({
    at: new Date().toISOString(),
    path: known.has(pathname) ? pathname : "other-player-path",
    method, stage, ...(status === undefined ? {} : { status }),
  }));
}
