/** Exercise the actual AWK hosts transformation, without touching /etc/hosts. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const source=fs.readFileSync('public/downloads/OldGrowtopia-Mac.command','utf8');
const program=source.match(/  awk '\n([\s\S]*?)\n  ' \/etc\/hosts/)?.[1];
assert(program,'extract the shipped hosts transformation');
const run=input=>{
  const result=spawnSync(process.platform==='win32'?'C:/msys64/usr/bin/awk.exe':'awk',[program],{input,encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr); return result.stdout;
};
const fixture='# hosts\n127.0.0.1 localhost\n::1 localhost\n192.0.2.1 growtopia1.com other.example # keep alias\n192.0.2.2 WWW.GROWTOPIA2.COM.\n192.0.2.3 evilgrowtopia1.com growtopia1.com.evil\n# growtopia1.com in a comment\n# OldGrowtopia discovery\n192.0.2.4 www.growtopia1.com # old game only\n';
const expected='# hosts\n127.0.0.1 localhost\n::1 localhost\n192.0.2.1 other.example # keep alias\n192.0.2.3 evilgrowtopia1.com growtopia1.com.evil\n# growtopia1.com in a comment\n# old game only\n';
assert.equal(run(fixture),expected);
assert.equal(run(expected),expected,'second pass preserves unrelated records');
assert(!/curl[^\n]*(?:\s-k\b|--insecure)|networksetup\s+-set/i.test(source),'no TLS bypass or proxy changes');
// The tool trusts exactly the published OldGrowtopia CA (name-constrained), like the Windows setup file.
const embedded=source.match(/<<'PEM'\n([\s\S]*?\n)PEM\n/)?.[1];
assert.equal(embedded,fs.readFileSync('certs/discovery/ca.crt','utf8').replace(/\r\n/g,'\n').trim()+'\n','embedded CA is certs/discovery/ca.crt');
const sha1=createHash('sha1').update(Buffer.from(embedded.replace(/-----[A-Z ]+-----|\s/g,''),'base64')).digest('hex').toUpperCase();
assert(source.includes(`CA_SHA1=${sha1}`),'remove uses the embedded CA thumbprint');
assert.equal((source.match(/add-trusted-cert/g)??[]).length,1,'one trust change, only in fix mode');
assert(source.includes('GAME_UDP_17091: NOT_TESTED'),'never infer UDP success from TCP');
console.log('7 macOS hosts/certificate/report checks passed; native macOS execution still requires the user device');
