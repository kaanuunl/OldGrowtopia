// Generate beside the live client so Windows never replaces its loaded engine DLL.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'.cache/vps-setup/economy-2026-10-14');fs.mkdirSync(out,{recursive:true});
const generated=path.join(root,'node_modules/.prisma/client-economy');
const schema=fs.readFileSync(path.join(root,'prisma/schema.prisma'),'utf8').replace('provider = "prisma-client-js"',`provider = "prisma-client-js"\n  output = ${JSON.stringify(generated.replace(/\\/g,'/'))}`);
const schemaPath=path.join(out,'schema.prisma');fs.writeFileSync(schemaPath,schema);
const r=spawnSync(process.execPath,[path.join(root,'node_modules/prisma/build/index.js'),'generate','--schema',schemaPath],{cwd:root,windowsHide:true,encoding:'utf8',timeout:60000,env:{...process.env,CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1'}});
assert.equal(r.status,0,'Isolated Prisma client generation failed');
// DLL version is unchanged; only schema-derived JS/type files need replacement.
for(const entry of fs.readdirSync(generated,{withFileTypes:true})){
 if(entry.isDirectory()){fs.cpSync(path.join(generated,entry.name),path.join(root,'node_modules/.prisma/client',entry.name),{recursive:true});continue;}
 if(!entry.isFile()||entry.name.endsWith('.node'))continue;
 fs.copyFileSync(path.join(generated,entry.name),path.join(root,'node_modules/.prisma/client',entry.name));
}
// Generated schema location is still the original application schema directory.
for(const name of ['index.js','default.js','edge.js']) {
 const p=path.join(root,'node_modules/.prisma/client',name);if(!fs.existsSync(p))continue;
 let t=fs.readFileSync(p,'utf8');
 t=t.replaceAll(path.join('.cache','vps-setup','economy-2026-10-14').replace(/\\/g,'/'),'prisma');
 t=t.replaceAll('.cache\\\\vps-setup\\\\economy-2026-10-14','prisma');
 fs.writeFileSync(p,t);
}
console.log('Prisma types and client generated; live engine DLL unchanged.');
