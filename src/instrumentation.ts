/**
 * Runs once when the server starts (Next.js instrumentation).
 *
 * The site's minute job (/api/cron/minute): moderation retries towards the
 * game, security event flushing, the end of expired paid memberships and
 * the DigiVend price sync. The World Lock Bank job (/api/cron/bank) runs
 * every 5 seconds.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const port = process.env.PORT ?? "3000";
  const secret = process.env.AUTH_SECRET ?? "";
  if (!secret) return;
  const run = () =>
    fetch(`http://127.0.0.1:${port}/api/cron/minute`, { method: "POST", headers: { "x-cron-secret": secret } }).catch(() => {});
  setTimeout(run, 30_000);
  setInterval(run, 60_000);
  /* The World Lock Bank settles every 5 seconds (src/lib/wl-bank.ts) */
  const bank = () =>
    fetch(`http://127.0.0.1:${port}/api/cron/bank`, { method: "POST", headers: { "x-cron-secret": secret } }).catch(() => {});
  setInterval(bank, 5_000);
}
