/** Offline backup. --stop-stack pauses this project's stack and restores its prior state. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { DatabaseSync, backup } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const privateDir = path.join(root, '.cache/vps-setup');
const readEnv = file => Object.fromEntries(fs.readFileSync(file,'utf8').split(/\r?\n/).map(l => l.match(/^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/)).filter(Boolean).map(m => [m[1],m[2].replace(/^["']|["']$/g,'')]));
const config = { ...readEnv(path.join(root,'.env')), ...readEnv(path.join(root,'.env.local')) };
const powershell = (command, environment = {}) => {
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{
    encoding:'utf8',windowsHide:true,env:{...process.env,...environment},timeout:60000,
  });
  if (result.error || result.status !== 0) throw new Error('Windows stack control failed; check the startup task and PM2 state.');
  return result.stdout.trim();
};
const taskEnvironment = { OGT_BACKUP_GAME_EXE:path.join(root,'server/main.exe') };
const pauseStack = async () => {
  const snapshot = JSON.parse(powershell('$ErrorActionPreference="Stop"; $task=Get-ScheduledTask -TaskName "OldGrowtopiaStack"; [ordered]@{Enabled=[bool]$task.Settings.Enabled; WasRunning=($task.State.ToString() -in @("Running","Queued"))} | ConvertTo-Json -Compress'));
  // Capture the prior state before disabling anything, so all later failures restore it.
  taskSnapshot = snapshot;
  powershell('$ErrorActionPreference="Stop"; Disable-ScheduledTask -TaskName "OldGrowtopiaStack" | Out-Null');
  if (snapshot.WasRunning) {
    const cli = path.join(root,'.tools/process-manager/node_modules/pm2/bin/pm2');
    const stopped = spawnSync(process.execPath,[cli,'stop','site-3000','proxy','game-server'],{
      encoding:'utf8',windowsHide:true,timeout:60000,
      env:{...process.env,PM2_HOME:path.join(privateDir,'pm2')},
    });
    if (stopped.error || stopped.status !== 0) throw new Error('Could not stop the three project processes gracefully.');
  }
  powershell('$ErrorActionPreference="Stop"; $deadline=[DateTime]::UtcNow.AddSeconds(45); do { $native=@(Get-CimInstance Win32_Process -Filter "Name=\'main.exe\'" | Where-Object { $_.ExecutablePath -eq $env:OGT_BACKUP_GAME_EXE }); if(!$native.Count){break}; Start-Sleep -Milliseconds 250 } while([DateTime]::UtcNow -lt $deadline); if($native.Count){throw "Native save/shutdown is still running"}; Stop-ScheduledTask -TaskName "OldGrowtopiaStack"',taskEnvironment);
};
const restoreStack = snapshot => powershell(
  '$ErrorActionPreference="Stop"; if($env:OGT_BACKUP_WAS_RUNNING -eq "true") { Enable-ScheduledTask -TaskName "OldGrowtopiaStack" | Out-Null; Start-ScheduledTask -TaskName "OldGrowtopiaStack" }; if($env:OGT_BACKUP_WAS_ENABLED -eq "true") { Enable-ScheduledTask -TaskName "OldGrowtopiaStack" | Out-Null } else { Disable-ScheduledTask -TaskName "OldGrowtopiaStack" | Out-Null }',
  { OGT_BACKUP_WAS_RUNNING:String(snapshot.WasRunning), OGT_BACKUP_WAS_ENABLED:String(snapshot.Enabled) },
);
const isListening = port => new Promise(resolve => {
  const socket = net.connect({host:'127.0.0.1',port});
  const done = value => { socket.destroy(); resolve(value); };
  socket.once('connect', () => done(true)); socket.once('error', () => done(false)); socket.setTimeout(2000, () => done(true));
});
async function requireStoppedStack() {
  if (await isListening(3000)) throw new Error('Stop site-3000 before taking a consistent backup.');
  const state = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '$ErrorActionPreference="Stop"; $task=Get-ScheduledTask -TaskName "OldGrowtopiaStack" -ErrorAction SilentlyContinue; $native=@(Get-CimInstance Win32_Process -Filter "Name=\'main.exe\'" | Where-Object { $_.ExecutablePath -eq $env:OGT_BACKUP_GAME_EXE }); [ordered]@{TaskState=$(if($task){$task.State.ToString()}else{"Absent"}); NativeProcesses=$native.Count} | ConvertTo-Json -Compress'],
    { encoding:'utf8', windowsHide:true, env:{...process.env, OGT_BACKUP_GAME_EXE:path.join(root,'server/main.exe')} });
  if (state.status !== 0) throw new Error('Could not verify that the startup task and game process are stopped.');
  const details = JSON.parse(state.stdout.trim());
  if (['Running','Queued'].includes(details.TaskState) || details.NativeProcesses !== 0) throw new Error('Stop the startup task and let the native game process finish saving before backing up.');
  const udp = spawnSync('netstat.exe',['-ano','-p','udp'],{encoding:'utf8',windowsHide:true});
  if (udp.status !== 0) throw new Error('Could not verify that the game server is stopped.');
  if (new RegExp(`:${Number(config.GAME_PORT || 17091)}\\s`).test(udp.stdout)) throw new Error('Stop game-server gracefully before taking a consistent backup.');
}
const args = process.argv.slice(2);
if (args.some(arg => arg !== '--stop-stack')) throw new Error('Usage: node scripts/backup-vps.mjs [--stop-stack]');
let taskSnapshot;
try {
if (args.includes('--stop-stack')) await pauseStack();
await requireStoppedStack();
const bin = path.join(root,'.tools/mariadb/mariadb-11.4.13-winx64/bin/mariadb-dump.exe');
if (!fs.existsSync(bin)) throw new Error('MariaDB dump executable not found at the configured VPS path.');
const stamp = new Date().toISOString().replace(/[:.]/g,'-');
const output = path.join(root,'data/backups',stamp);
fs.mkdirSync(output,{recursive:true});
const acl = spawnSync('icacls.exe',[output,'/inheritance:r','/grant:r','*S-1-5-32-544:(OI)(CI)F','*S-1-5-18:(OI)(CI)F'],{stdio:'ignore'});
if (acl.status !== 0) throw new Error('Backup ACL could not be restricted.');
const sqlFile = path.join(output,'game.sql');
const descriptor = fs.openSync(sqlFile,'wx');
let result;
try {
  // Write binary output directly. Never decode SQL blobs as JavaScript UTF-8.
  result = spawnSync(bin,[`--defaults-file=${path.join(privateDir,'database-admin.cnf')}`,'--single-transaction','--hex-blob','--routines','--triggers','--events','--no-tablespaces',config.GAME_DB_NAME || 'oldgrowtopia'],{stdio:['ignore',descriptor,'pipe']});
} finally { fs.closeSync(descriptor); }
if (result.status !== 0) throw new Error(`MariaDB backup failed (exit ${result.status}); incomplete backup remains for inspection.`);
const databaseUrl = config.DATABASE_URL;
if (!databaseUrl?.startsWith('file:')) throw new Error('Unexpected SQLite database URL.');
const siteFile = path.resolve(root,'prisma',databaseUrl.slice(5));
const site = new DatabaseSync(siteFile,{readOnly:true});
try { await backup(site,path.join(output,'site.db')); } finally { site.close(); }
for (const name of ['.env','.env.local','server/mysql_login.txt','server/server_data.php']) {
  const destination = path.join(output,name); fs.mkdirSync(path.dirname(destination),{recursive:true}); fs.copyFileSync(path.join(root,name),destination);
}
fs.mkdirSync(path.join(output,'private'),{recursive:true});
for (const name of ['database-admin.cnf','database.env','production-keys.env','database-report.json','game-data-verified.json','site-data-verified.json']) {
  fs.copyFileSync(path.join(privateDir,name),path.join(output,'private',name));
}
fs.copyFileSync(path.join(root,'data/founder-credentials.json'),path.join(output,'private/founder-credentials.json'));
await requireStoppedStack();
const hashes = Object.fromEntries(['game.sql','site.db'].map(name => [name,crypto.createHash('sha256').update(fs.readFileSync(path.join(output,name))).digest('hex')]));
fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify({createdAt:new Date().toISOString(),database:config.GAME_DB_NAME,offline:true,hexBlob:true,hashes},null,2)+'\n');
console.log(`Consistent binary-safe backup saved: ${output}`);
} finally {
  if (taskSnapshot) restoreStack(taskSnapshot);
}
