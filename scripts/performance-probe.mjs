/** Bounded, read-only production timings. No credentials or response bodies are recorded. */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
require('@next/env').loadEnvConfig(root, false, { info() {}, error() {} });
const output = path.resolve(process.argv[2] || path.join(root, '.cache/performance.json'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const summary = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = p => +sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)].toFixed(2);
  return { samples: values.length, minMs: at(.001), medianMs: at(.5), p95Ms: at(.95), maxMs: at(1) };
};
const report = { at: new Date().toISOString(), scope: 'VPS-local probes; public timings originate on the VPS, not on a player device', http: {}, database: {} };
async function probe(name, url, options = {}, count = 15) {
  const values = [], statuses = {}, errors = {};
  const request = new URL(url).protocol === 'https:' ? https.request : http.request;
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    await new Promise(resolve => {
      const req = request(url, { method: 'GET', timeout: 8000, ...options }, res => {
        statuses[res.statusCode] = (statuses[res.statusCode] || 0) + 1;
        res.resume(); res.on('end', () => { values.push(performance.now() - start); resolve(); });
        res.on('error', err => { errors[err.code || 'RESPONSE_ERROR'] = (errors[err.code || 'RESPONSE_ERROR'] || 0) + 1; resolve(); });
      });
      req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })));
      req.on('error', err => { errors[err.code || 'REQUEST_ERROR'] = (errors[err.code || 'REQUEST_ERROR'] || 0) + 1; resolve(); });
      req.end();
    });
    await sleep(150);
  }
  report.http[name] = { ...(values.length ? summary(values) : {}), statuses, errors };
  console.log(name, JSON.stringify(report.http[name]));
}
await probe('localPing', 'http://127.0.0.1:3000/api/ping');
await probe('localHome', 'http://127.0.0.1:3000/');
await probe('localDiscovery', 'http://127.0.0.1:3000/growtopia/server_data.php');
await probe('proxyDiscovery', 'http://127.0.0.1/growtopia/server_data.php');
await probe('publicPing', 'https://oldgrowtopia.com/api/ping');
await probe('publicHome', 'https://oldgrowtopia.com/');
// This is an explicit trust comparison, not a macOS compatibility test.
await probe('discoverySystemTrust', 'https://127.0.0.1/growtopia/server_data.php', { servername: 'www.growtopia1.com' }, 1);
const caFile = process.env.DISCOVERY_CA_CERT || path.join(root, 'certs/discovery/ca.crt');
if (fs.existsSync(caFile)) await probe('discoveryExistingCA', 'https://127.0.0.1/growtopia/server_data.php', { servername: 'www.growtopia1.com', ca: fs.readFileSync(caFile) }, 3);
const db = await mysql.createConnection({ host: process.env.GAME_DB_HOST, port: Number(process.env.GAME_DB_PORT || 3306), user: process.env.GAME_DB_USER, password: process.env.GAME_DB_PASSWORD, database: process.env.GAME_DB_NAME, connectTimeout: 3000 });
try {
  const values = [];
  for (let i = 0; i < 30; i++) { const start = performance.now(); await db.query('SELECT 1'); values.push(performance.now() - start); }
  report.database.selectOne = summary(values);
  for (const [kind, names] of Object.entries({
    status: ['Uptime','Questions','Slow_queries','Threads_connected','Threads_running','Max_used_connections','Created_tmp_disk_tables','Created_tmp_tables','Innodb_buffer_pool_read_requests','Innodb_buffer_pool_reads','Innodb_buffer_pool_pages_data','Innodb_buffer_pool_pages_free','Innodb_row_lock_waits','Innodb_row_lock_time','Select_full_join','Table_locks_waited'],
    variables: ['version','innodb_buffer_pool_size','innodb_flush_log_at_trx_commit','sync_binlog','max_connections','table_open_cache','thread_cache_size','performance_schema','long_query_time']
  })) {
    const [rows] = await db.query(`SHOW GLOBAL ${kind === 'status' ? 'STATUS' : 'VARIABLES'} WHERE Variable_name IN (${names.map(() => '?').join(',')})`, names);
    report.database[kind] = Object.fromEntries(rows.map(r => [r.Variable_name, r.Value]));
  }
  const [sizes] = await db.query('SELECT COUNT(*) AS tables_count, SUM(data_length) AS data_bytes, SUM(index_length) AS index_bytes FROM information_schema.tables WHERE table_schema = DATABASE()');
  report.database.size = sizes[0];
  console.log('database', JSON.stringify(report.database));
} finally { await db.end(); }
const pm2 = JSON.parse(execFileSync(process.execPath, [path.join(root, '.tools/process-manager/node_modules/pm2/bin/pm2'), 'jlist'], { encoding: 'utf8', env: { ...process.env, PM2_HOME: path.join(root, '.cache/vps-setup/pm2') }, windowsHide: true }));
report.processes = pm2.map(p => ({ name: p.name, pid: p.pid, status: p.pm2_env.status, restarts: p.pm2_env.restart_time, memoryBytes: p.monit?.memory, cpuPercent: p.monit?.cpu }));
const logs = path.join(root, '.cache/vps-setup/pm2/logs');
report.recentSignals = {};
for (const name of ['game-server-out.log', 'proxy-out.log']) {
  const file = path.join(logs, name);
  if (!fs.existsSync(file)) continue;
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, buf = Buffer.alloc(Math.min(size, 1024 * 1024));
  try { fs.readSync(fd, buf, 0, buf.length, size - buf.length); } finally { fs.closeSync(fd); }
  const lines = buf.toString('utf8').split('\n');
  const slowMs = [...buf.toString('utf8').matchAll(/\[slow\][^\r\n]*? (\d+) ms/g)].map(m => +m[1]);
  report.recentSignals[name] = { sampledBytes: buf.length, lines: lines.length, certificateUnknown: lines.filter(l => /certificate unknown/i.test(l)).length, slowEvents: slowMs.length, ...(slowMs.length ? { slow: summary(slowMs) } : {}) };
}
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(report, null, 2));
console.log('saved', output);
