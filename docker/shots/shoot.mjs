// Screenshot rig: captures every page at desktop and phone width and
// reports console errors and horizontal overflow.
//   docker compose --profile shots run --rm shots
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.env.BASE ?? "http://site:3000";
const INTERNAL_HTTP = new URL(BASE).origin === "http://site:3000";
const INTERNAL_COOP_WARNING = "The Cross-Origin-Opener-Policy header has been ignored, because the URL's origin was untrustworthy.";
const [name, value] = (process.env.SESSION_COOKIE ?? "").split(/=(.*)/s);
const PAGES = (process.env.PAGES ??
  "/ /panel /items /market /pricing /status /connect /support /faq /terms /panel/settings /panel/notifications /panel/worlds /panel/activity /panel/store /panel/market /panel/plan /panel/cart /panel/inventory /panel/social /panel/quests /panel/admin /login /register").split(/\s+/).filter(Boolean);
const OUT = "/out";
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const report = [];
for (const [label, viewport] of [["pc", { width: 1440, height: 900 }], ["mobil", { width: 390, height: 844 }]]) {
  for (const path of PAGES) {
    const pathname = new URL(path, BASE).pathname.replace(/\/+$/, "") || "/";
    const guest = ["/login", "/register", "/giris", "/kayit"].some((route) => pathname === route || pathname.startsWith(route + "/"));
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: label === "mobil", hasTouch: label === "mobil" });
    if (!guest && name) await ctx.addCookies([{ name, value, url: BASE }]);
    const page = await ctx.newPage();
    const errors = [];
    const warnings = [];
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const message = m.text();
      if (INTERNAL_HTTP && message.startsWith(INTERNAL_COOP_WARNING)) warnings.push(message.slice(0, 200));
      else errors.push(message.slice(0, 200));
    });
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    const t0 = Date.now();
    const res = await page.goto(BASE + path, { waitUntil: "load" }).catch((e) => { errors.push("NAVIGATION: " + String(e).slice(0, 200)); return null; });
    const status = res?.status();
    if (!Number.isInteger(status)) errors.push("NAVIGATION: no valid HTTP response");
    else if (status >= 400) errors.push(`NAVIGATION: HTTP ${status}`);
    await page.waitForTimeout(600);
    const ms = Date.now() - t0;
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch((e) => { errors.push("LAYOUT CHECK: " + String(e).slice(0, 200)); return null; });
    if (overflow > 0) errors.push(`HORIZONTAL OVERFLOW: ${overflow}px`);
    const file = `${label}${path.replaceAll("/", "_") || "_root"}.png`;
    await page.screenshot({ path: `${OUT}/${file}`, fullPage: true }).catch((e) => errors.push("SCREENSHOT: " + String(e).slice(0, 200)));
    if (process.env.OPEN_CHAT && !guest) {
      const btn = page.locator('button[aria-controls="ogt-chat"]');
      if (await btn.count()) {
        try {
          await btn.click({ timeout: 4000 });
          await page.waitForTimeout(1200);
          await page.screenshot({ path: `${OUT}/${label}${path.replaceAll("/", "_")}_chat.png` });
        } catch (error) {
          errors.push("CHAT: " + String(error).slice(0, 200));
          const cover = await page.evaluate(() => {
            const button = document.querySelector('button[aria-controls="ogt-chat"]');
            if (!button) return "button missing";
            const r = button.getBoundingClientRect();
            const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return e ? e.outerHTML.slice(0, 180) : "none";
          }).catch((e) => "diagnostic unavailable: " + String(e).slice(0, 200));
          errors.push("CHAT BUTTON COVER: " + cover);
        }
      }
    }
    report.push({ label, path, status, url: page.url().replace(BASE, ""), ms, overflow, errors, warnings });
    await ctx.close();
  }
}
await browser.close();
for (const r of report) {
  console.log(`${r.label.padEnd(5)} ${String(r.status).padEnd(4)} ${String(r.ms).padStart(5)}ms overflow=${r.overflow}px ${r.path}${r.url !== r.path ? " -> " + r.url : ""}${r.errors.length ? "\n      ERROR: " + r.errors.join("\n      ERROR: ") : ""}`);
  for (const warning of r.warnings) console.log("      WARNING (internal HTTP): " + warning);
}
if (report.some((r) => r.errors.length > 0)) process.exitCode = 1;
