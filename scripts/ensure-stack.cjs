const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),home=path.join(root,'.cache/vps-setup/pm2');
const pm2=path.join(root,'.tools/process-manager/node_modules/pm2/bin/pm2');
const expected=['site-3000','proxy','game-server','ops-monitor','ops-backup'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function call(args){const p=spawnSync(process.execPath,[pm2,...args],{cwd:root,windowsHide:true,encoding:'utf8',timeout:45000,env:{...process.env,PM2_HOME:home}});if(p.status!==0)throw Error(`PM2 kontrolu basarisiz: ${p.error?.code||p.status}; ${(p.stderr||'').slice(0,600)}`);return p.stdout;}
async function main(){
 // Wait for pm2-runtime from the startup task before invoking its CLI.
 for(let i=0;i<45;i++){
  try{const pid=Number(fs.readFileSync(path.join(home,'pm2.pid'),'utf8').trim());process.kill(pid,0);break;}catch{if(i===44)throw Error('OldGrowtopiaStack gorevi PM2 baslatamadi');await sleep(1000);}
 }
 let rows=JSON.parse(call(['jlist']));
 for(const name of expected){
  const row=rows.find(p=>p.name===name);
  if(!row)call(['start','ecosystem.config.cjs','--only',name]);
  else if(['stopped','errored'].includes(row.pm2_env.status))call(['restart',name]);
 }
 let local=false,game=false;
 for(let i=0;i<40;i++){
  try{const response=await fetch('http://127.0.0.1:3000/api/status',{signal:AbortSignal.timeout(5000)});if(response.ok){const data=await response.json();local=true;game=data.game?.online===true;}}catch{}
  if(local&&game)break;
  await sleep(1500);
 }
 rows=JSON.parse(call(['jlist'])).filter(p=>expected.includes(p.name)).map(p=>({name:p.name,status:p.pm2_env.status,pid:p.pid}));
 const good=expected.every(n=>rows.some(p=>p.name===n&&p.status==='online'))&&local&&game;
 let publicSite=false;
 try{publicSite=(await fetch('https://oldgrowtopia.com/api/ping',{signal:AbortSignal.timeout(10000)})).ok;}catch{}
 fs.writeFileSync(path.join(root,'.cache/vps-setup/startup-status.json'),JSON.stringify({at:new Date().toISOString(),processes:rows,localSite:local,game,publicSite},null,2));
 for(const row of rows)console.log(`${row.name}: ${row.status}`);
 console.log(`Site HTTP: ${local?'OK':'HATA'} | Oyun: ${game?'OK':'HATA'} | Internet: ${publicSite?'OK':'HATA'}`);
 if(!good||!publicSite)throw Error('Bir servis saglik kontrolunu gecemedi; startup-status.json kaydedildi.');
 call(['save']);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
