import { chromium } from "playwright";

/*
  Profile picture and title check: log in, verify that the avatar in the
  panel's profile box and the title icon next to the name really load,
  take a screenshot.
*/
const BASE = process.env.BASE;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
await page.goto(BASE + "/giris");
await page.fill('input[name="growId"]', process.env.U);
await page.fill('input[name="password"]', process.env.P);
await Promise.all([page.waitForURL(/panel/, { timeout: 20000 }).catch(() => {}), page.click('button[type="submit"]')]);
await page.goto(BASE + "/panel?view=me");
await page.waitForTimeout(2500);
const imgs = await page.evaluate(() =>
  Array.from(document.images)
    .filter((i) => /\/api\/(avatar|title-icon)\//.test(i.src))
    .map((i) => ({ src: i.src.replace(location.origin, ""), ok: i.complete && i.naturalWidth > 0, w: i.naturalWidth, h: i.naturalHeight })),
);
console.log(JSON.stringify(imgs));
await page.screenshot({ path: "/out/profile.png", clip: { x: 0, y: 0, width: 1280, height: 520 } });
await browser.close();
