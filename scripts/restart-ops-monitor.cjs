// Release only the operations monitor and verify its first persisted heartbeat.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const reportDir = path.join(root, '.cache/vps-setup/resume-2026-10-13');
function pm2(args) {
  const r = spawnSync(process.execPath, [path.join(root, '.tools/process-manager/node_modules/pm2/bin/pm2'), ...args], {
    cwd: root, windowsHide: true, encoding: 'utf8', timeout: 60000,
    env: { ...process.env, PM2_HOME: path.join(root, '.cache/vps-setup/pm2') },
  });
  assert.equal(r.status, 0, `PM2 ${args[0]} failed`);
  return r.stdout;
}
const snapshot = () => JSON.parse(pm2(['jlist'])).map(p => ({ name: p.name, pid: p.pid, status: p.pm2_env.status }));
async function main() {
  require('@next/env').loadEnvConfig(root, false, { info() {}, error() {} });
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ host: process.env.GAME_DB_HOST || '127.0.0.1',
    port: Number(process.env.GAME_DB_PORT || 3306), user: process.env.GAME_DB_USER,
    password: process.env.GAME_DB_PASSWORD, database: process.env.GAME_DB_NAME });
  try {
    const before = snapshot();
    assert(before.some(p => p.name === 'ops-monitor' && p.status === 'online'));
    const startedAt = Math.floor(Date.now() / 1000);
    fs.writeFileSync(path.join(reportDir, 'monitor-restart.log'), pm2(['startOrRestart', 'ecosystem.config.cjs', '--only', 'ops-monitor', '--update-env']));
    const fresh = snapshot().find(p => p.name === 'ops-monitor');
    assert(fresh && fresh.status === 'online');
    let heartbeat;
    for (let i = 0; i < 90; i++) {
      const [rows] = await conn.query("SELECT value FROM ops_status WHERE name='monitor'");
      const value = rows[0] && JSON.parse(rows[0].value);
      if (value && value.pid === fresh.pid && value.at >= startedAt) { heartbeat = value; break; }
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    assert(heartbeat, 'Fresh monitor heartbeat not received');
    assert(Array.isArray(heartbeat.errors) && heartbeat.errors.length === 0, 'Monitor reported errors; inspect its protected status/log');
    const after = snapshot();
    for (const p of before.filter(p => p.name !== 'ops-monitor')) assert.equal(after.find(q => q.name === p.name)?.pid, p.pid, `${p.name} restarted unexpectedly`);
    assert(after.every(p => p.status === 'online'));
    assert.equal(after.find(p => p.name === 'ops-monitor').pid, fresh.pid, 'Monitor restarted unexpectedly');
    pm2(['save']);
    const report = { at: new Date().toISOString(), before, after, heartbeat, scope: 'Only ops-monitor restarted; fresh database heartbeat without errors.' };
    fs.writeFileSync(path.join(reportDir, 'monitor-verified.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally { await conn.end(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
