// Release the tested candidate with a queued fresh backup, graceful stop and binary rollback.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const evidence = path.join(root, '.cache/vps-setup/player-detail-2026-10-14');
const out = path.join(evidence, 'release');
const candidate = path.join(root, 'server/main-playerdetail.exe');
const live = path.join(root, 'server/main.exe');
const expected = 'be3f23bed3685024453738c333adc016a94ae0a3f9999c7822167eedfca46b4b';
const cap = Number(process.argv[2] || '50');
assert([50, 100].includes(cap), 'Capacity must be a tested 50 or 100');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function pm2(args, timeout = 60000) {
  const r = spawnSync(process.execPath, [path.join(root, '.tools/process-manager/node_modules/pm2/bin/pm2'), ...args], {
    cwd: root, windowsHide: true, encoding: 'utf8', timeout,
    env: { ...process.env, PM2_HOME: path.join(root, '.cache/vps-setup/pm2') },
  });
  assert.equal(r.status, 0, `PM2 ${args[0]} failed`);
  return r.stdout;
}
const processes = () => JSON.parse(pm2(['jlist'])).map(p => ({ name: p.name, pid: p.pid, status: p.pm2_env.status,
  ...(p.name === 'site-3000' ? { dist: p.pm2_env.NEXT_DIST_DIR } : {}) }));
async function copy(from, to) {
  for (let i = 0; ; i++) {
    try { fs.copyFileSync(from, to); return; }
    catch (error) { if (i === 20) throw error; await sleep(1000); }
  }
}
function hello() {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/ops-probe-hello.mjs'), '127.0.0.1', '17091', '8000'],
    { cwd: root, windowsHide: true, encoding: 'utf8', timeout: 15000 });
  return r.status === 0 && r.stdout.includes('hello');
}
async function freshBackup(secret, before, previousHash) {
  const base = path.join(root, 'data/backups');
  // Retention may delete children of these folders; refuse path escapes/junctions first.
  for (const dir of ['auto', 'builds', 'requests', 'results']) {
    const expectedDir = path.join(base, dir);
    assert.equal(fs.realpathSync(expectedDir).toLowerCase(), expectedDir.toLowerCase());
    for (const entry of fs.readdirSync(expectedDir)) assert(fs.realpathSync(path.join(expectedDir, entry)).toLowerCase().startsWith(expectedDir.toLowerCase() + path.sep));
  }
  assert(before.some(p => p.name === 'ops-backup' && p.status === 'online'), 'Backup worker must be running');
  const id = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
  const r = { id, action: 'backup', backup: '', parts: [], by: 'game-release', at: Date.now() };
  const text = ['ogt-backup-request-v1', r.id, r.action, r.backup, '', r.by, String(r.at)].join('|');
  const signed = { ...r, sig: crypto.createHmac('sha256', secret).update(text).digest('hex') };
  const temporary = path.join(base, 'requests', `${id}.tmp`);
  fs.writeFileSync(temporary, JSON.stringify(signed), { flag: 'wx', mode: 0o600 });
  fs.renameSync(temporary, path.join(base, 'requests', `${id}.json`));
  let result;
  for (let i = 0; i < 150; i++) {
    const file = path.join(base, 'results', `${id}.json`);
    if (fs.existsSync(file)) {
      result = JSON.parse(fs.readFileSync(file));
      if (result.status === 'done') break;
      assert(!['failed', 'refused'].includes(result.status), 'Queued backup failed; inspect protected backup result');
    }
    await sleep(2000);
  }
  assert.equal(result?.status, 'done', 'Fresh backup did not complete; game was not stopped');
  assert.match(result.backup, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-manual$/);
  const dir = path.join(base, 'auto', result.backup);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json')));
  const site = before.find(p => p.name === 'site-3000');
  assert.equal(manifest.siteBuild.dir, site.dist);
  assert.equal(manifest.siteBuild.buildId, fs.readFileSync(path.join(root, site.dist, 'BUILD_ID'), 'utf8').trim());
  assert.equal(manifest.gameBuild.sha256, previousHash);
  for (const [name, info] of Object.entries(manifest.files)) {
    const file = path.resolve(dir, name);
    assert(file.startsWith(dir + path.sep), 'Unexpected backup file path');
    assert.equal(fs.statSync(file).size, info.size);
    assert.equal(hash(file), info.sha256);
  }
  return { id: result.backup, request: id, files: Object.keys(manifest.files).length, siteBuild: manifest.siteBuild };
}
async function startAndVerify(wantedHash, conn) {
  const errorFile = path.join(root, '.cache/vps-setup/pm2/logs/game-server-error.log');
  const offset = fs.existsSync(errorFile) ? fs.statSync(errorFile).size : 0;
  const start = Math.floor(Date.now() / 1000);
  pm2(['startOrRestart', 'ecosystem.config.cjs', '--only', 'game-server', '--update-env']);
  assert.equal(hash(live), wantedHash);
  let answered = false;
  for (let i = 0; i < 12 && !answered; i++) { await sleep(1500); answered = hello(); }
  assert(answered, 'Game did not answer ENet hello');
  const first = processes().find(p => p.name === 'game-server');
  await sleep(15000);
  const after = processes().find(p => p.name === 'game-server');
  assert.equal(after?.status, 'online'); assert.equal(after.pid, first.pid, 'Game restarted unexpectedly');
  assert(hello(), 'Game stopped answering ENet hello');
  const [rows] = await conn.query('SELECT running,players,worlds,beat_at FROM server_status WHERE id=1');
  const beat = rows[0];
  assert(beat && Number(beat.running) === 1 && Number(beat.beat_at) >= start && Date.now() / 1000 - Number(beat.beat_at) <= 30, 'Fresh game heartbeat missing');
  if (wantedHash === expected) {
    const [columns] = await conn.query("SHOW COLUMNS FROM world LIKE 'friend_entrances'");
    assert.equal(columns.length, 1, 'Friends Entrance persistence column is missing');
    const [chat] = await conn.query('SELECT enabled_at,last_flush_at,dropped FROM game_public_chat_status WHERE id=1');
    assert(chat[0] && Number(chat[0].last_flush_at) >= start && Number(chat[0].dropped) === 0, 'Public chat recorder is not healthy');
  }
  const errors = fs.existsSync(errorFile) ? fs.readFileSync(errorFile).subarray(offset).toString('utf8') : '';
  assert(!/\[schema\]|\[MariaDB\]|could not|fatal/i.test(errors), 'Startup database/schema failure; inspect protected game log');
  return { ...after, heartbeat: beat, startupErrorLines: errors.trim() ? errors.trim().split(/\r?\n/).length : 0 };
}
async function main() {
  assert.equal(hash(candidate), expected, 'Candidate differs from tested build');
  const testFiles = ['regression-final.log'];
  const tests = testFiles.map(name => {
    const file = path.join(evidence, name), log = fs.readFileSync(file, 'utf8');
    assert(/Result: \d+ passed, 0 failed/.test(log) && !/\[FAIL\]/.test(log), `${name} must pass`);
    assert(fs.statSync(file).mtimeMs > fs.statSync(candidate).mtimeMs, `${name} predates candidate`);
    return { file: name, sha256: hash(file), result: log.match(/Result: \d+ passed, 0 failed/)[0] };
  });
  const load = JSON.parse(fs.readFileSync(path.join(evidence, 'load-results.json'))).find(r => r.players === cap);
  assert(load && load.candidate_sha256 === expected, 'Capacity result must match this binary');
  assert(load.client.in_world === cap && load.client.failed === 0 && load.client.pending_login === 0 && load.client.chat_unanswered === 0, 'Capacity run has unfinished/failed traffic');
  assert(load.client.chat_echo_ms_p95 >= 0 && load.client.chat_echo_ms_p95 < 250, 'Capacity latency exceeds release threshold');
  const originals = Object.fromEntries(['.env', '.env.local'].map(name => [name, fs.readFileSync(path.join(root, name), 'utf8')]));
  require('@next/env').loadEnvConfig(root, false, { info() {}, error() {} });
  assert((process.env.AUTH_SECRET || '').length >= 32);
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ host: process.env.GAME_DB_HOST || '127.0.0.1', port: Number(process.env.GAME_DB_PORT || 3306),
    user: process.env.GAME_DB_USER, password: process.env.GAME_DB_PASSWORD, database: process.env.GAME_DB_NAME });
  try {
    fs.mkdirSync(out, { recursive: true });
    const before = processes(); assert(before.every(p => p.status === 'online'));
    const previous = hash(live); assert.notEqual(previous, expected, 'This build is already live');
    const backup = await freshBackup(process.env.AUTH_SECRET, before, previous);
    console.log(`Fresh backup verified: ${backup.id} (${backup.files} files)`);
    const oldBinary = path.join(out, `main-before-${previous.slice(0, 16)}.exe`);
    if (!fs.existsSync(oldBinary)) fs.copyFileSync(live, oldBinary);
    assert.equal(hash(oldBinary), previous);
    try {
      pm2(['stop', 'game-server'], 90000);
      await copy(candidate, live);
      for (const [name, content] of Object.entries(originals)) {
        const setting = `GAME_MAX_PLAYERS="${cap}"`;
        fs.writeFileSync(path.join(root, name), /^GAME_MAX_PLAYERS=.*$/m.test(content) ? content.replace(/^GAME_MAX_PLAYERS=.*$/m, setting) : `${content.trimEnd()}\n${setting}\n`);
      }
      const game = await startAndVerify(expected, conn);
      const after = processes();
      for (const p of before.filter(p => p.name !== 'game-server')) assert.equal(after.find(q => q.name === p.name)?.pid, p.pid, `${p.name} restarted unexpectedly`);
      assert(after.every(p => p.status === 'online'));
      pm2(['save']);
      const report = { at: new Date().toISOString(), build: expected, previous, cap, backup, oldBinary, tests, load, before, after, game };
      fs.writeFileSync(path.join(out, 'deployed.json'), JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report, null, 2));
    } catch (error) {
      console.error('Release failed; restoring previous binary and capacity setting:', error.message);
      pm2(['stop', 'game-server'], 90000);
      await copy(oldBinary, live);
      for (const [name, content] of Object.entries(originals)) fs.writeFileSync(path.join(root, name), content);
      const restored = await startAndVerify(previous, conn); pm2(['save']);
      fs.writeFileSync(path.join(out, 'rolled-back.json'), JSON.stringify({ at: new Date().toISOString(), restored, previous }, null, 2));
      throw new Error('Release rolled back; previous game is verified online');
    }
  } finally { await conn.end(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
