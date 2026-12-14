// Additive migration only. Snapshot and balance/history fingerprints precede any schema write.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {DatabaseSync,backup}=require('node:sqlite');
const root=path.resolve(__dirname,'..');
require('@next/env').loadEnvConfig(root,false,{info(){},error(){}});
const dbPath=path.resolve(root,'prisma',process.env.DATABASE_URL.slice(5).split('?')[0]);
const dir=path.join(root,'.cache/vps-setup/economy-2026-10-14');fs.mkdirSync(dir,{recursive:true});
function fingerprint(db){return Object.fromEntries([
 ['wallets','SELECT id,oldTokens,tokenQuarters,worldLocks FROM User ORDER BY id'],
 ['orders','SELECT * FROM "Order" ORDER BY id'],['topups','SELECT id,tokens,amountEur,status FROM TopUpRequest ORDER BY id'],
 ['payouts','SELECT id,tokens,status FROM Payout ORDER BY id']
].map(([name,sql])=>[name,crypto.createHash('sha256').update(JSON.stringify(db.prepare(sql).all())).digest('hex')]));}
async function main(){
 const db=new DatabaseSync(dbPath);db.exec('PRAGMA busy_timeout=15000');
 try{
  const additions=[['User','tokenCents','INTEGER NOT NULL DEFAULT 0'],['Delivery','refundUserId','TEXT'],['Delivery','refundTokenCents','INTEGER NOT NULL DEFAULT 0'],['Delivery','settledAt','DATETIME']];
  const missing=additions.filter(([table,col])=>!db.prepare(`PRAGMA table_info("${table}")`).all().some(r=>r.name===col));
  if(!missing.length){console.log('Economy schema already present; no changes.');return;}
  const snapshot=path.join(dir,`before-schema-${Date.now()}.sqlite`);
  await backup(db,snapshot);
  const copy=new DatabaseSync(snapshot,{readOnly:true});assert.equal(Object.values(copy.prepare('PRAGMA quick_check').get())[0],'ok');copy.close();
  db.exec('BEGIN IMMEDIATE');
  const before=fingerprint(db);
  try{
   for(const [table,col,type] of missing)db.exec(`ALTER TABLE "${table}" ADD COLUMN "${col}" ${type}`);
   assert.deepEqual(fingerprint(db),before,'Balances and historical prices must remain unchanged');
   assert.equal(db.prepare('SELECT COUNT(*) AS n FROM User WHERE tokenCents <> 0').get().n,0);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  fs.writeFileSync(path.join(dir,'schema-verified.json'),JSON.stringify({at:new Date().toISOString(),snapshot,added:missing.map(x=>`${x[0]}.${x[1]}`),preserved:before},null,2));
  console.log('Schema added; SQLite backup verified; balances, orders, top-ups and payouts unchanged.');
 }finally{db.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
