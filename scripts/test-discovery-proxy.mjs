import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { discoveryData } from '../src/lib/discovery-data.mjs';
const require = createRequire(import.meta.url);
require('@next/env').loadEnvConfig(process.cwd(), false, {info(){},error(){}});
const ca = fs.readFileSync(process.env.DISCOVERY_CA_CERT || 'certs/discovery/ca.crt');
const pause = ms => new Promise(r => setTimeout(r, ms));
async function port() {
  const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const n = s.address().port; await new Promise(r => s.close(r)); return n;
}
const upstream = http.createServer((req, res) => {
  res.writeHead(req.url.startsWith('/api/config/') ? 200 : 503);
  res.end(req.url.startsWith('/api/config/') ? 'fixture profile' : 'unavailable');
});
await new Promise(r => upstream.listen(0, '127.0.0.1', r));
const httpPort = await port(), tlsPort = await port();
const env = {...process.env, TLS_PORT: String(tlsPort), HTTP_PORTS: String(httpPort), TLS_TARGET_HOST:'127.0.0.1', TLS_TARGET_PORT:String(upstream.address().port),
  GAME_PUBLIC_HOST:'198.51.100.42',GAME_PORT:'17091',LOGIN_HOST:'login.example.invalid',GAME_MAINTENANCE:'false',GAME_DEBUG:'0',GAME_LOGIN_TRACE_UNTIL:'',
  TLS_ALLOW:'^/(growtopia/server_data\\.php|api/config/hosts)/?$',HTTP_ALLOW:'^/(growtopia/server_data\\.php|api/config/hosts)/?$',HTTP_RATE:'100',GAME_DISCOVERY_FAST_PATH:'1'};
const child = spawn(process.execPath,[path.resolve(process.argv[2] || 'proxy/tls.mjs')],{env,stdio:'ignore',windowsHide:true});
function request(urlPath='/growtopia/server_data.php', method='GET', body='', tls=false) {
  return new Promise((resolve, reject) => {
    const req = (tls ? https : http).request({hostname:'127.0.0.1',port:tls?tlsPort:httpPort,path:urlPath,method,servername:'www.growtopia1.com',ca,timeout:2000}, res => {
      let value='';res.setEncoding('utf8');res.on('data',d=>value+=d);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:value}));
    });
    req.on('timeout',()=>req.destroy(new Error('timeout')));req.on('error',reject);req.end(body);
  });
}
let checks=0;
try {
  let ready=false;
  for(let i=0;i<50&&!ready;i++){try{await request('/not-found');ready=true;}catch{await pause(100);}}
  assert(ready,'test proxy starts');
  const expected=discoveryData(env);
  const liveBody=await fetch('http://127.0.0.1:3000/growtopia/server_data.php').then(r=>r.text());
  assert.equal(discoveryData(process.env), liveBody, 'formatter matches the deployed discovery byte for byte'); checks++;
  for(const tls of [false,true]) for(const method of ['GET','POST','HEAD']) {
    const r=await request(undefined,method,method==='POST'?'version=5.59&platform=mac':'',tls);
    assert.equal(r.status,200,'discovery must work even when upstream is unavailable');
    assert.equal(r.body,method==='HEAD'?'':expected); assert.equal(r.headers['content-length'],String(Buffer.byteLength(expected)));
    assert.equal(r.headers['transfer-encoding'],undefined); assert.equal(r.headers['cache-control'],'no-store'); checks++;
  }
  for(const invalid of ['/growtopia/../login','/growtopia/%2e%2e/login','//login','/growtopia/%252e%252e/login']) {
    assert.equal((await request(invalid)).status,400);checks++;
  }
  assert.equal((await request('/login')).status,404); checks++;
  assert.equal((await request(undefined,'DELETE')).status,405); checks++;
  assert.equal((await request(undefined,'POST','x'.repeat(65537))).status,413); checks++;
  assert.equal((await request('/api/config/hosts')).body,'fixture profile'); checks++;
  assert.equal(discoveryData({...env,GAME_MAINTENANCE:'Maintenance'}),'#maint|Maintenance\nRTENDMARKERBS1001'); checks++;
  let limited=false;
  for(let i=0;i<101;i++) { if((await request()).status===429){limited=true;break;} }
  assert(limited,'fast path retains shared rate limit');checks++;
  console.log(`${checks} discovery proxy checks passed`);
} finally {
  child.kill(); await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));
  upstream.closeAllConnections();await new Promise(r=>upstream.close(r));
}
