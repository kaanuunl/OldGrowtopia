import { chromium } from "playwright";
const BASE = "http://site:3000";
const [name, value] = process.env.SESSION_COOKIE.split(/=(.*)/s);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addCookies([{ name, value, url: BASE }]);
const p = await ctx.newPage();
await p.goto(BASE + "/panel", { waitUntil: "networkidle" });
await p.screenshot({ path: "/out/probe.png", fullPage: true });
console.log("scroll", await p.evaluate(() => [scrollY, innerHeight, document.documentElement.scrollHeight]));
console.log(await p.evaluate(() => {
  const d = document.querySelector(".gt-dock");
  const cs = d && getComputedStyle(d);
  const r = d?.getBoundingClientRect();
  const at = r && document.elementFromPoint(r.x + r.width - 10, r.y + r.height / 2);
  let chain = [];
  for (let e = d?.parentElement; e; e = e.parentElement) {
    const c = getComputedStyle(e);
    if (c.zIndex !== "auto" || c.transform !== "none" || c.isolation === "isolate" || c.filter !== "none" || c.contain !== "none") chain.push(e.tagName + "." + e.className.slice(0, 40) + " z=" + c.zIndex + " t=" + c.transform + " f=" + c.filter);
  }
  return JSON.stringify({ pos: cs?.position, z: cs?.zIndex, rect: r, top: at?.outerHTML.slice(0, 160), chain }, null, 1);
}));
await b.close();
