const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const folder = path.join(root, '.cache/vps-setup/player-detail-2026-10-14');
async function main() {
  const env = Object.fromEntries(fs.readFileSync(path.join(root, '.cache/vps-setup/test.env'), 'utf8').split(/\r?\n/).flatMap(line => {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/); return m ? [[m[1], m[2]]] : [];
  }));
  require('./assert-isolated-test.ts').assertIsolatedTest(env, root);
  assert.equal(env.GAME_DB_NAME, 'oldgrowtopia_test');
  const load = JSON.parse(fs.readFileSync(path.join(folder, 'load-results.json')))[0];
  const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'server/main-playerdetail.exe'))).digest('hex');
  assert.equal(load.candidate_sha256, hash);
  const sql = await require('mysql2/promise').createConnection({ host: env.GAME_DB_HOST, user: env.GAME_DB_USER, password: env.GAME_DB_PASSWORD, database: env.GAME_DB_NAME });
  try {
    const [[status]] = await sql.query('SELECT dropped,last_flush_at FROM game_public_chat_status WHERE id=1');
    assert.equal(Number(status.dropped), 0, 'Test recorder dropped messages');
    const start = Math.floor(new Date(load.measured_at).getTime() / 1000 - load.client.seconds - 10);
    const [[rows]] = await sql.query("SELECT COUNT(*) AS count,MAX(OCTET_LENGTH(body)) AS maxBytes FROM game_public_chat WHERE growid LIKE ? AND occurred_at >= ?", [`Ld${load.players}x%`, start]);
    assert(Number(rows.count) >= load.client.chat_lines, 'Not all echoed load-test messages reached the audit store');
    const report = { at: new Date().toISOString(), candidate: hash, players: load.players, echoedMessages: load.client.chat_lines, storedMessages: Number(rows.count), dropped: Number(status.dropped), maxBytes: Number(rows.maxBytes), productionMutated: false };
    fs.writeFileSync(path.join(folder, 'chat-load-verified.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally { await sql.end(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
