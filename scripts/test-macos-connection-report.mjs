/** Run the shipped check mode with deterministic platform/network fixtures. */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const dir=path.resolve('.cache/vps-setup/connection-followup-20261019');
fs.mkdirSync(dir,{recursive:true});
const fixture=path.join(dir,'mac-report-fixture.sh');
fs.writeFileSync(fixture,`#!/bin/bash
export PATH=/usr/bin:/bin:$PATH
uname() { if [ "\${1:-}" = -s ]; then echo Darwin; else echo arm64; fi; }
sw_vers() { echo 15.0; }
dscacheutil() { echo 'ip_address: 203.0.113.10'; }
scutil() { echo 'HTTPEnable : 0'; }
route() { echo 'interface: en0'; }
defaults() { echo fixture; }
security() { [ "$1" = verify-cert ] || echo 'UNEXPECTED_SECURITY'; return 1; }
sudo() { echo 'UNEXPECTED_SUDO'; return 99; }
curl() {
  local url='' out=/dev/null posted=0
  while [ "$#" -gt 0 ]; do
    case "$1" in
      -o) out="$2"; shift;;
      --data-binary) posted=1; shift;;
      http://*|https://*) url="$1";;
    esac
    shift
  done
  case "$url" in
    http://www.growtopia1.com/*) printf 'server|203.0.113.10\\nport|17091\\n' > "$out";;
    https://www.growtopia1.com/*) return 60;;
    https://oldgrowtopia.com/api/ping) :;;
    https://oldgrowtopia.com/player/login/dashboard)
      [ "$posted" = 1 ] || return 2
      case "$MAC_REPORT_CASE" in
        unavailable) return 22;;
        wrong-page) printf '<html>temporary error</html>' > "$out";;
        healthy) printf '<form action="/player/growid/login/validate"><input name="_token"><input name="growId"><input name="password"></form>' > "$out";;
      esac;;
    *) return 3;;
  esac
}
source "$1" check
`);
const bash=process.platform==='win32'?'C:/msys64/usr/bin/bash.exe':'bash';
for(const scenario of ['unavailable','wrong-page','healthy']){
  const r=spawnSync(bash,[fixture,'public/downloads/OldGrowtopia-Mac.command'],{encoding:'utf8',windowsHide:true,timeout:15000,env:{...process.env,MAC_REPORT_CASE:scenario}});
  assert.equal(r.status,0,r.stderr);
  assert(!r.stdout.includes('UNEXPECTED_SUDO'),'check mode must not request privileged changes');
  assert(!r.stdout.includes('UNEXPECTED_SECURITY'),'check mode only reads certificate trust');
  assert(r.stdout.includes('CERTIFICATE: NOT_TRUSTED'),'certificate trust is reported');
  if(scenario!=='healthy')assert(!r.stdout.includes('PUBLIC_LOGIN_HTTPS: OK'),'site ping must not falsely certify an unavailable or invalid login page');
  assert(r.stdout.includes('PUBLIC_SITE_HTTPS: OK'),`${scenario}: site reachability reported separately`);
  const result=scenario==='healthy'?'OK':'FAILED';
  assert(r.stdout.includes(`PUBLIC_LOGIN_FORM_HTTPS: ${result}`),`${scenario}: real POST login form must determine login result`);
  assert(r.stdout.includes('DISCOVERY_SYSTEM_TLS: CERTIFICATE_NOT_TRUSTED'),'TLS result must stay distinct');
  assert(r.stdout.includes('GAME_UDP_17091: NOT_TESTED'));
}
assert.equal(fs.readFileSync('public/downloads/OldGrowtopia-Mac.command','utf8'),fs.readFileSync('public/growtopia/OldGrowtopia-Mac.command','utf8'),'both published copies match');
console.log('3 shipped Mac diagnostic scenarios passed: login unavailable, wrong HTML, valid form; no real macOS login inferred');
