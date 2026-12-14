import { chromium } from "playwright";
const BASE = process.env.BASE;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
page.on("response", (r) => { if (r.status() >= 300 && r.status() < 400) console.log("REDIRECT", r.status(), r.url().replace(BASE, ""), "->", (r.headers()["location"] || "").replace(BASE, "")); });
await page.goto(BASE + "/giris");
await page.fill('input[name="growId"]', process.env.U);
await page.fill('input[name="password"]', process.env.P);
await Promise.all([page.waitForURL(/panel/, { timeout: 20000 }).catch(() => {}), page.click('button[type="submit"]')]);
console.log("after login:", page.url().replace(BASE, ""));
console.log("cookies:", (await ctx.cookies()).map((c) => `${c.name} secure=${c.secure} exp=${c.expires}`).join(" | "));
for (const p of ["/panel/dunyalar", "/panel/canta", "/esyalar", "/panel", "/panel/sosyal", "/market"]) {
  await page.goto(BASE + p);
  await page.waitForTimeout(800);
  console.log(p, "=>", page.url().replace(BASE, ""));
}
const img = await page.evaluate(async () => { const r = await fetch("/api/avatar/Founder"); return r.status + " " + r.headers.get("content-type") + " " + r.url; });
console.log("avatar:", img);
await browser.close();
