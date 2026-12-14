const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function edit(file, fn) { const p = path.join(root, file); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); }
function imp(text, clause, module) { return text.includes(`from "${module}"`) ? text : text.replace(/(import )/, `import ${clause} from "${module}";\n$1`); }
const walletFiles = ['src/components/app-shell.tsx', 'src/app/panel/page.tsx', 'src/lib/player-details.ts', 'src/components/founder-tokens.tsx', 'src/lib/actions.ts', 'src/lib/cart-actions.ts', 'src/lib/payout-actions.ts', 'src/lib/transfers.ts', 'src/lib/admin-actions.ts'];
for (const file of walletFiles) edit(file, text => {
  text = text.replace(/oldTokens: true, tokenQuarters: true/g, 'oldTokens: true, tokenQuarters: true, tokenCents: true');
  text = text.replace(/oldTokens: true(?!, tokenQuarters)/g, 'oldTokens: true, tokenQuarters: true, tokenCents: true');
  if (/fresh\?\.oldTokens|r\.user\.oldTokens/.test(text)) {
    text = imp(text, '{ tokenBalance }', '@/lib/tokens');
    text = text.replace(/fresh\?\.oldTokens \?\? 0/g, '(fresh ? tokenBalance(fresh) : 0)').replace(/num\(r\.user\.oldTokens\)/g, 'num(tokenBalance(r.user))');
  }
  return text;
});
for (const file of ['src/app/panel/store/page.tsx','src/app/panel/plan/page.tsx','src/app/(site)/market/page.tsx','src/app/panel/market/page.tsx']) edit(file,text=>{
  text = imp(text,'{ tokenBalance }','@/lib/tokens');
  return text.replace(/user\.oldTokens/g,'tokenBalance(user)');
});
edit('src/app/panel/admin/players/[growId]/page.tsx',text=>imp(text,'{ tokenBalance }','@/lib/tokens').replace('site.oldTokens + site.tokenQuarters / 4','tokenBalance(site)'));
edit('src/components/admin-users.tsx',text=>{
  text = imp(text,'{ tokenBalance }','@/lib/tokens').replace(/u\.oldTokens/g,'tokenBalance(u)');
  return text.replace('name="oldTokens"','name="oldTokens"\n                          step="0.01"');
});
edit('src/lib/admin-actions.ts',text=>{
  text = imp(text,'{ tokenBalance, parseTokens }','@/lib/tokens');
  text = text.replace('tokensRaw !== String(target.oldTokens)', 'tokensRaw !== String(tokenBalance(target))');
  text = text.replace('const tokens = Number(tokensRaw);','const tokens = parseTokens(tokensRaw);');
  text = text.replace('!Number.isInteger(tokens) || tokens < 0 || tokens > 1_000_000','tokens === null || tokens > 1_000_000');
  text = text.replace('tokens !== target.oldTokens','tokens !== tokenBalance(target)');
  text = text.replace('data.oldTokens = tokens;', 'data.oldTokens = Math.floor(tokens);\n      data.tokenCents = Math.round(tokens * 100) % 100;\n      data.tokenQuarters = 0;');
  text = text.replace('OldToken: ${target.oldTokens}', 'OldToken: ${tokenBalance(target)}');
  return text.replace('{ oldTokens: target.oldTokens }', '{ oldTokens: target.oldTokens, tokenQuarters: target.tokenQuarters, tokenCents: target.tokenCents }');
});
edit('src/lib/exchange-actions.ts',text=>{
  text = text.replace('import { credit, runLedger, spend } from "@/lib/ledger";', 'import { purchaseCurrency } from "@/lib/currency-purchase";\nimport { tokenBalance, parseTokens, missingTokens } from "@/lib/tokens";\nimport { flushDeliveries } from "@/lib/market";');
  text = text.replace('import { packEffect }', 'import { packEffect, customExchangePack }').replace('import { queueGrant } from "@/lib/game-db";\n','');
  const startComment = text.indexOf('/**');
  const endComment = text.indexOf('export async function buyCurrencyAction');
  text = text.slice(0,startComment) + '/** Spend OldToken atomically; gem purchases enter the durable delivery outbox. */\n' + text.slice(endComment);
  text = text.replace('const pack = await findExchangePack(packId);', 'const pack = packId === "custom"\n    ? customExchangePack(String(formData.get("kind") ?? ""), parseTokens(formData.get("tokens")))\n    : await findExchangePack(packId);');
  text = text.replace('await reportForged(user, "buyCurrencyAction", `unknown exchange pack ${describe(packId)}`);', 'if (packId !== "custom") await reportForged(user, "buyCurrencyAction", `unknown exchange pack ${describe(packId)}`);');
  const start = text.indexOf('  const effect = packEffect(pack);');
  const end = text.indexOf('  await recordSiteSecurityEvent', start);
  text = text.slice(0,start) + `  if (packId !== "custom" && parseTokens(formData.get("quoteTokens")) !== pack.tokens) {
    return { error: await msg("packInvalid") };
  }
  const effect = packEffect(pack);
  const paid = await purchaseCurrency(user, pack);
  if (!paid.ok) {
    const fresh = await db.user.findUnique({ where: { id: user.id }, select: { oldTokens: true, tokenQuarters: true, tokenCents: true } });
    const have = fresh ? tokenBalance(fresh) : 0;
    return { error: await msg("notEnoughTokens", { need: pack.tokens, have, missing: missingTokens(pack.tokens, have) }) };
  }
  // A transport failure leaves the committed outbox row for the minute job to retry.
  if (effect.gems) await flushDeliveries().catch(() => {});

` + text.slice(end);
  return text;
});
edit('src/app/panel/admin/store/page.tsx',text=>text.replace('name="tokens" inputMode="numeric" defaultValue={isNew ? "" : pack.tokens} placeholder={l.priceOt}', 'name="tokens" inputMode="decimal" defaultValue={isNew ? "" : pack.tokens} placeholder={l.priceOt}'));
edit('src/components/exchange-shop.tsx',text=>text.replace('name="packId" value={pack.id} />','name="packId" value={pack.id} />\n                  <input type="hidden" name="quoteTokens" value={pack.tokens} />'));
console.log('Wallet readers, guarded staff edits and durable exchange flow updated.');
