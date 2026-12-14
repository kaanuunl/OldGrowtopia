import type { PrismaClient } from "@prisma/client";
import { economyBrowser } from "./economy-http-browser";

/** Submit the real rendered React forms against the isolated Next server. */
export async function checkEconomyHttp(prisma: PrismaClient, base: string, cookies: Record<string, string>, check: (name: string, ok: unknown) => void, fixtureDir: string, payoutCalculator = false, minimumTen = false) {
  const user = await prisma.user.findUniqueOrThrow({ where: { growIdKey: "httpplayer" } });
  await prisma.user.update({ where: { id: user.id }, data: { oldTokens: 0, tokenQuarters: 1, tokenCents: 20 } });
  async function page(role: string, route: string) {
    return (await fetch(base + route, { headers: { cookie: cookies[role] ?? "" }, signal: AbortSignal.timeout(30000) })).text();
  }
  const market = await page("PLAYER", "/market");
  check("market shows exact fixed rate and fractional wallet", market.includes("20,000,000 gems") && market.includes("0.45") && market.includes("data-custom-exchange"));
  const store = await page("PLAYER", "/panel/store");
  check("top-up page states five-token minimum and one-euro rate", store.includes("Minimum top-up: 5 OldToken") && store.includes("1 OldToken = €1"));
  const pricing = await page("PLAYER", "/pricing");
  check("published price list has 5/10/25/50 token packs", [5,10,25,50].every(n => pricing.includes(`${n} OldToken`)) && !pricing.includes("1 OldToken</h3>"));
  const browser = await economyBrowser(base, cookies, fixtureDir);
  const post = browser.post;
  try {
  const fresh = () => prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const cents = async () => { const u = await fresh(); return u.oldTokens * 100 + u.tokenQuarters * 25 + u.tokenCents; };
  const startWl = user.worldLocks;
  const purchase = await post({ tokens: "0,20", kind: "WL" });
  check("HTTP purchase accepts comma decimal and credits exactly 20 DL", await cents() === 25 && (await fresh()).worldLocks === startWl + 2000);
  check("hydrated form shows purchase feedback and refreshed token balance", purchase.text.includes("0.25") && !purchase.text.includes("0.45"));
  await post({ tokens: "0.001", kind: "WL" });
  check("HTTP sub-cent purchase is rejected without debit", await cents() === 25 && (await fresh()).worldLocks === startWl + 2000);
  for (let i = 0; i < 3; i++) await post({ packId: "wl-200", quoteTokens: "1" });
  check("removed packs from old tabs neither debit nor auto-ban", await cents() === 25 && !(await fresh()).banned && await prisma.securityOutbox.count({ where: { userId: user.id, highConfidence: true } }) === 0);
  await post({ quoteTokens: "0.01" }, "PLAYER", "dl-20");
  check("stale or forged pack quote cannot debit the wallet", await cents() === 25);
  await post({ tokens: "0.20", kind: "GEMS" });
  check("HTTP gem purchase is refused (gems come with the store packs) without debit", await cents() === 25 && await prisma.delivery.count({ where: { refundUserId: user.id } }) === 0);
  await post({ tokens: "0.20", kind: "WL" });
  check("HTTP second WL purchase debits exactly 0.20", await cents() === 5);
  await post({ tokens: "0.20", kind: "WL" });
  check("HTTP insufficient balance leaves wallet unchanged", await cents() === 5);
  const guestBody = new FormData();
  guestBody.set("packId", "custom"); guestBody.set("tokens", "0.01"); guestBody.set("kind", "WL");
  const guest = await fetch(base + "/market", { method: "POST", body: guestBody, redirect: "manual", headers: { origin: base }, signal: AbortSignal.timeout(30000) });
  check("anonymous purchase rejected with no debit", [307, 308].includes(guest.status) && (guest.headers.get("location") ?? "").includes("/login") && await cents() === 5);
  const admin = await page("ADMIN", "/panel/admin/store");
  check("the site has no price editor any more (prices are not edited from the site)", !admin.includes('name="priceEur"') && !admin.includes('name="questReward'));
  if (payoutCalculator) {
    await prisma.user.update({ where: { id: user.id }, data: { oldTokens: 12, tokenQuarters: 0, tokenCents: 25, locale: "en" } });
    const payoutsBefore = await prisma.payout.count({ where: { userId: user.id } });
    await browser.openPayout();
    let q = await browser.payoutQuote("10", "payout-desktop-en");
    check("typing 10 OT immediately shows 2 fee, 8 net and 2.25 remaining", q.valid && q.fee === "2" && q.net === "8" && q.remaining === "2.25" && q.text.includes("OldToken equivalent") && !q.overflow);
    q = await browser.payoutQuote("10.0");
    check("whole-number decimal notation matches server validation", q.valid && q.net === "8" && q.remaining === "2.25");
    q = await browser.payoutQuote("1e1");
    check("numeric exponent notation matches server validation", q.valid && q.net === "8" && q.remaining === "2.25");
    q = await browser.payoutQuote(minimumTen ? "12" : "2");
    check("changing amount recalculates fee, net and remaining balance", q.valid && q.fee === (minimumTen ? "2.4" : "0.4") && q.net === (minimumTen ? "9.6" : "1.6") && q.remaining === (minimumTen ? "0.25" : "10.25"));
    q = await browser.payoutQuote(minimumTen ? "9" : "1");
    check("below-minimum withdrawal displays warning and cannot submit", !q.valid && q.warning && q.remaining === null);
    if (minimumTen) {
      await browser.submitPayout(false, true);
      check("server rejects 9 OT despite bypassed browser minimum", await cents() === 1225 && await prisma.payout.count({ where: { userId: user.id } }) === payoutsBefore);
      q = await browser.payoutQuote("2");
      check("previous 2 OT minimum is rejected by the new form", !q.valid && q.warning);
    }
    q = await browser.payoutQuote("13");
    check("over-balance quote displays warning without a negative remaining balance", !q.valid && q.warning && q.net === "10.4" && q.remaining === null);
    q = await browser.payoutQuote("2.5");
    check("fractional withdrawal remains invalid and clears previous quote", !q.valid && q.net === null);
    q = await browser.payoutQuote("");
    check("empty input clears stale quote and prompts for an amount", !q.valid && q.net === null && q.text.includes("Enter the OldToken amount"));
    q = await browser.payoutQuote("-1");
    check("negative withdrawal cannot show a payable quote", !q.valid && q.net === null);
    check("preview edits never debit tokens or create payout requests", await cents() === 1225 && await prisma.payout.count({ where: { userId: user.id } }) === payoutsBefore);
    await prisma.user.update({ where: { id: user.id }, data: { locale: "tr" } });
    await browser.openPayout(390);
    q = await browser.payoutQuote("10", "payout-mobile-tr");
    check("Turkish mobile quote stays visible without horizontal overflow", q.net === "8" && q.text.includes("Eline geçecek net tutar") && q.text.includes("OldToken karşılığı: 8 OT") && !q.overflow);
    await browser.submitPayout();
    const payout = await prisma.payout.findFirstOrThrow({ where: { userId: user.id, status: "PENDING" } });
    check("real isolated withdrawal matches preview, debits 10 and locks pending form", payout.tokens === 10 && payout.feePercent === 20 && payout.netEur === 8 && await cents() === 225);
  }
  } finally { await browser.close(); }
}
