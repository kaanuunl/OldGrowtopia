// Prepare release helpers from the already exercised web/backup procedures.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'.cache/vps-setup/economy-2026-10-14');
let deploy=fs.readFileSync(path.join(root,'.cache/vps-setup/player-detail-2026-10-14/deploy-web.cjs'),'utf8');
deploy=deploy.replaceAll('.next-players-20261014','.next-economy-20261015');
deploy=deploy.replaceAll("timeout: 30000", "timeout: 60000");
deploy=deploy.replace("'/panel/admin/players/Founder', '/terms'", "'/panel/admin/players/Founder', '/terms', '/market', '/panel/store', '/pricing', '/panel/admin/store'");
deploy=deploy.replace("    pages.push(route);",`    if (route === '/market') {
      assert(html.includes('data-custom-exchange') && /20[,.]000[,.]000/.test(html), 'Fractional exchange or exact gem rate missing');
      assert(/name="packId" value="bgl-1"/.test(html) && /name="quoteTokens" value="0.2"/.test(html), 'New BGL/fractional pack prices missing');
    }
    if (route === '/panel/store' || route === '/pricing') {
      for (const n of [5, 10, 25, 50]) assert(html.includes(n + ' OldToken'), 'Top-up pack missing: ' + n);
      assert(/Minimum top-up: 5|En az 5 OldToken/.test(html), 'Minimum top-up notice missing');
    }
    pages.push(route);`);
const game=fs.readFileSync(path.join(root,'scripts/deploy-game-player-details.cjs'),'utf8');
const backup=game.slice(game.indexOf('async function freshBackup'),game.indexOf('async function startAndVerify'));
deploy=deploy.replace('async function main() {',`const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
${backup}
async function main() {`);
deploy=deploy.replace('  const before = processes();','  const before = processes();\n  const backup = await freshBackup(config.AUTH_SECRET, before, hash(path.join(root, "server/main.exe")));\n  console.log(`Fresh backup verified: ${backup.id}`);');
deploy=deploy.replace('dist, local, published, before, after,','dist, local, published, before, after, backup,');
deploy=deploy.replace('Founder player details and public chat privacy notice; Dirt theme preserved; public and founder pages checked; no account or certificate changes.','Fixed 1 EUR/OT/BGL rates, minimum 5 OT top-up, exact fractional purchases and durable gem refunds; Dirt theme and player details preserved.');
fs.writeFileSync(path.join(dir,'deploy-web.cjs'),deploy);
console.log('Economy release helper prepared with fresh backup and public route checks.');
