// Prepare reviewable release scripts; this file itself does not deploy anything.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dir = path.join(root, '.cache/vps-setup/player-detail-2026-10-14');
const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'server/main-playerdetail.exe'))).digest('hex');
let game = fs.readFileSync(path.join(__dirname, 'deploy-game-checkpoint3.cjs'), 'utf8');
game = game.replace("'.cache/vps-setup/game-2026-10-10'", "'.cache/vps-setup/player-detail-2026-10-14'")
  .replace("'release-20261014'", "'release'")
  .replace('server/main-checkpoint3.exe', 'server/main-playerdetail.exe')
  .replace('b4e128cae67963cc0889524f68cbdc204f71183e4d47416f98f5079bbd9ab9bf', hash)
  .replace("process.argv[2] || '100'", "process.argv[2] || '50'")
  .replace("['regression-checkpoint3-final.log', 'metadata-checkpoint3-final.log']", "['regression-final.log']")
  .replace("'load/load-results-v2.json'", "'load-results.json'")
  .replace("assert.equal(columns.length, 1, 'Friends Entrance persistence column is missing');", `assert.equal(columns.length, 1, 'Friends Entrance persistence column is missing');
    const [chat] = await conn.query('SELECT enabled_at,last_flush_at,dropped FROM game_public_chat_status WHERE id=1');
    assert(chat[0] && Number(chat[0].last_flush_at) >= start && Number(chat[0].dropped) === 0, 'Public chat recorder is not healthy');`);
fs.writeFileSync(path.join(__dirname, 'deploy-game-player-details.cjs'), game);
let web = fs.readFileSync(path.join(root, '.cache/vps-setup/resume-2026-10-13/deploy-web.cjs'), 'utf8');
web = web.replaceAll('.next-security-20261013', '.next-players-20261014')
  .replace("'/panel/admin/audit']", "'/panel/admin/audit', '/panel/admin/players/Founder', '/terms']")
  .replace("if (route.startsWith('/panel/admin/'))", "if (route === '/panel/admin/security' || route === '/panel/admin/audit')")
  .replace('    pages.push(route);', `    if (route === '/panel/admin/players/Founder') assert(html.includes('data-player-details') && /Backpack|çanta/.test(html), 'Player detail view missing');
    if (route === '/terms') assert(/100.000|100,000/.test(html), 'Public chat notice missing');
    pages.push(route);`)
  .replace("  return { pages, background:", `  const guest = await fetch(origin + '/panel/admin/players/Founder', { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  assert([307,308].includes(guest.status) && (guest.headers.get('location') || '').includes('/login'), 'Anonymous request received a protected page');
  return { pages, guestPrivacy: 'verified after authenticated request', background:`)
  .replace("'src/components/security-event-context.tsx'", "'src/components/security-event-context.tsx', 'src/lib/player-details.ts', 'src/app/panel/admin/players/[growId]/page.tsx', 'src/components/player-inventory.tsx'")
  .replace('Security event geography/explanations and founder privacy;', 'Founder player details and public chat privacy notice;');
fs.writeFileSync(path.join(dir, 'deploy-web.cjs'), web);
let render = fs.readFileSync(path.join(root, '.cache/vps-setup/resume-2026-10-13/render-security.cjs'), 'utf8');
render = render.replace("{ name: 'security-desktop', route: '/panel/admin/security?source=vps', width: 1440, height: 1000 }", "{ name: 'player-desktop', route: '/panel/admin/players/Founder', width: 1440, height: 1000 }")
  .replace("{ name: 'security-mobile', route: '/panel/admin/security?source=vps', width: 390, height: 844 }", "{ name: 'player-mobile', route: '/panel/admin/players/Founder', width: 390, height: 844 }")
  .replace("{ name: 'audit-mobile', route: '/panel/admin/audit', width: 390, height: 844 }", "{ name: 'player-mobile-chat', route: '/panel/admin/players/Founder#public-messages', width: 390, height: 844 }")
  .replace("[...document.querySelectorAll('article')].find(a=>a.querySelector('details'))?.scrollIntoView({block:'center'})", "location.hash && document.querySelector(location.hash)?.scrollIntoView({block:'start'})")
  .replace("securityContextPresent:/Technical event detail|Teknik olay kaydı/.test(document.body.innerText),", "playerDetailsPresent:!!document.querySelector('[data-player-details]'),")
  .replace("attributionPresent:document.body.innerText.includes('IP geolocation by DB-IP'),", "chatPresent:/Recent public game messages|Son herkese açık oyun mesajları/.test(document.body.innerText), dataUnavailable:/This data could not be read|Bu veri okunamadı/.test(document.body.innerText),")
  .replace("assert(metrics.securityContextPresent && metrics.attributionPresent, 'Security event UI missing');", "assert(metrics.playerDetailsPresent && metrics.chatPresent, 'Player detail UI missing'); assert(!metrics.dataUnavailable, 'Live player data unavailable');");
fs.writeFileSync(path.join(dir, 'render-player.cjs'), render);
console.log(JSON.stringify({ prepared: ['scripts/deploy-game-player-details.cjs', 'deploy-web.cjs', 'render-player.cjs'], candidate: hash }));
