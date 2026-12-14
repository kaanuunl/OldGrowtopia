import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import mysql from 'mysql2/promise';
import { assertIsolatedTest } from './assert-isolated-test.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const env = Object.fromEntries(fs.readFileSync(path.join(root,'.cache/vps-setup/test.env'),'utf8').split(/\r?\n/).map(l => l.match(/^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/)).filter(Boolean).map(m => [m[1],m[2].replace(/^["']|["']$/g,'')]));
assertIsolatedTest(env);
const db = await mysql.createConnection({host:env.GAME_DB_HOST,port:Number(env.GAME_DB_PORT || 3306),user:env.GAME_DB_USER,password:env.GAME_DB_PASSWORD,database:env.GAME_DB_NAME});
const table = '_vps_backup_binary';
const payload = Buffer.from([0,255,254,128,192,224,159,152,255,92,39,10,13,0,127]);
const file = path.join(root,'.cache/vps-setup/binary-backup-regression.sql');
const bin = path.join(root,'.tools/mariadb/mariadb-11.4.13-winx64/bin');
const defaults = `--defaults-file=${path.join(root,'.cache/vps-setup/database-admin.cnf')}`;
try {
  await db.query(`CREATE TABLE ${table} (id INT PRIMARY KEY, payload LONGBLOB NOT NULL)`);
  await db.query(`INSERT INTO ${table} VALUES (1, ?)`,[payload]);
  let descriptor = fs.openSync(file,'w');
  let dump;
  try { dump = spawnSync(path.join(bin,'mariadb-dump.exe'),[defaults,'--single-transaction','--hex-blob',env.GAME_DB_NAME,table],{stdio:['ignore',descriptor,'pipe']}); } finally {fs.closeSync(descriptor);}
  if (dump.status !== 0) throw new Error('Binary dump failed');
  if (!fs.readFileSync(file,'utf8').includes('0x'+payload.toString('hex').toUpperCase())) throw new Error('Dump did not encode the original bytes as hexadecimal');
  await db.query(`DROP TABLE ${table}`);
  descriptor = fs.openSync(file,'r');
  let restore;
  try {restore = spawnSync(path.join(bin,'mariadb.exe'),[defaults,env.GAME_DB_NAME],{stdio:[descriptor,'ignore','pipe']});} finally {fs.closeSync(descriptor);}
  if (restore.status !== 0) throw new Error('Binary restore failed');
  const [rows] = await db.query(`SELECT payload FROM ${table} WHERE id=1`);
  if (!Buffer.isBuffer(rows[0]?.payload) || !rows[0].payload.equals(payload)) throw new Error('Restored binary bytes differ from the source');
  console.log('Binary backup regression passed: dump, hex encoding, restore and exact byte equality.');
} finally { await db.query(`DROP TABLE IF EXISTS ${table}`); await db.end(); }
