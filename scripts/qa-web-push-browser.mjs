import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { memoryStore, receiver } from './qa-web-push.mjs';
import { createPushHandler } from '../server/push-handler.mjs';
import { createPushTicket, pushStatus } from '../server/web-push.mjs';
const root=process.cwd(), artifacts=path.join(root,'.qa/web-push');fs.mkdirSync(artifacts,{recursive:true});
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'fly-push-browser-'));
const executable=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium'].filter(Boolean).find(fs.existsSync);
assert.ok(executable,'Chromium is required');
const store=memoryStore(), rec=receiver(), clock=Date.parse('2026-12-02T00:00:00Z');
const origin='https://fly-view-personal.vercel.app';
let testNotifications=0;
const handler=createPushHandler({env:{FLY_VIEW_SYNC_TOKEN:'synthetic-browser-test-token-only'},storeFactory:()=>store,now:()=>clock,fetchImpl:async()=>{testNotifications++;return new Response(null,{status:201});}});
const ticket=await createPushTicket(store,clock,'android'), fragment=new URL(ticket.setupUrl).hash;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const until=async(label,check)=>{for(let i=0;i<150;i++){if(await check())return;await sleep(100);}throw Error(`Timed out: ${label}`);};
const requests=[];
const server=createServer(async(req,res)=>{
  try{
    if(req.url.startsWith('/api/push')){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks);
      requests.push({method:req.method,url:req.url});
      // Isolated fixture adapter: no public service and no production credential.
      const response=await handler(new Request(origin+req.url,{method:req.method,headers:{'Content-Type':'application/json',Origin:origin},...(body.length?{body}:{} )}));
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    const url=new URL(req.url,'http://127.0.0.1');
    if(!['/push.html','/push-setup.js','/push.css','/icons/icon.svg'].includes(url.pathname)){res.writeHead(404);res.end();return;}
    const file=path.join(root,'apps/reader/public',url.pathname.slice(1));
    res.setHeader('Content-Type',url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.svg')?'image/svg+xml':'text/html');
    res.end(fs.readFileSync(file));
  }catch{res.writeHead(500);res.end('test fixture failed');}
});
let browser,ws,cdp;const checks=[];
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=spawn(executable,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
  await until('browser',()=>fs.existsSync(path.join(profile,'DevToolsActivePort')));
  const port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0],pages=await(await fetch(`http://127.0.0.1:${port}/json`)).json();
  ws=new WebSocket(pages.find(page=>page.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  let seq=0;const jobs=new Map();ws.addEventListener('message',event=>{const message=JSON.parse(event.data),job=jobs.get(message.id);if(job){jobs.delete(message.id);clearTimeout(job.timer);message.error?job.reject(Error(JSON.stringify(message.error))):job.resolve(message.result);}});
  cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;jobs.set(id,{resolve,reject,timer:setTimeout(()=>reject(Error(method)),20000)});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);return result.result.value;};
  const screenshot=async name=>{const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`${name}.png`),Buffer.from(shot.data,'base64'));};
  const tap=async selector=>{const r=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`);for(const type of ['mousePressed','mouseReleased'])await cdp('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...r});};
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const fixture=${JSON.stringify(rec.subscription)};window.__qaPermissionCalls=0;window.__qaSubscribeOptions=null;const subscription={get options(){return {applicationServerKey:Uint8Array.from(JSON.parse(localStorage.getItem('qa-push-key')||'[]')).buffer}},endpoint:fixture.endpoint,toJSON:()=>fixture,unsubscribe:async()=>{localStorage.removeItem('qa-subscribed');localStorage.setItem('qa-unsubscribes',String(Number(localStorage.getItem('qa-unsubscribes')||0)+1));return true}};const registration={active:{state:'activated'},pushManager:{getSubscription:async()=>localStorage.getItem('qa-subscribed')?subscription:null,subscribe:async options=>{window.__qaSubscribeOptions={visible:options.userVisibleOnly,keyLength:options.applicationServerKey.length};localStorage.setItem('qa-subscribed','1');localStorage.setItem('qa-push-key',JSON.stringify([...options.applicationServerKey]));return subscription}}};Object.defineProperty(navigator,'serviceWorker',{value:{getRegistration:async()=>registration,register:async(url,options)=>{if(url!=='/push-worker.js'||options.scope!=='/push.html')throw Error('wrong worker');return registration},ready:Promise.resolve(registration)}});window.PushManager=function(){};window.Notification=Object.assign(function(){},{permission:'default',requestPermission:async()=>{window.__qaPermissionCalls++;return 'granted'}});})();`});
  const local=`http://127.0.0.1:${server.address().port}`;
  await cdp('Page.navigate',{url:local+'/push.html'+fragment});
  await until('ready',()=>evaluate('document.querySelector("#subscribe")&&!document.querySelector("#subscribe").disabled'));
  assert.equal(await evaluate('location.hash'),'');assert.equal(await evaluate('window.__qaPermissionCalls'),0);assert.equal((await pushStatus(store,clock)).activeSubscriptions,0);await screenshot('01-consent-before-subscription');
  await tap('#subscribe');await until('registered',async()=> (await pushStatus(store,clock)).activeSubscriptions===1);
  await until('confirmation',()=>evaluate('document.querySelector("#status").textContent.includes("登记成功")'));
  assert.equal(await evaluate('window.__qaPermissionCalls'),1);assert.deepEqual(await evaluate('window.__qaSubscribeOptions'),{visible:true,keyLength:65});
  assert.ok(await evaluate('Boolean(JSON.parse(localStorage.getItem("fly-view:web-push-registration:v1"))?.revokeToken)'));await screenshot('02-registered');
  assert.ok(await evaluate('document.querySelector("#complete-native").href.startsWith("flyview://push-ready?ticket=")'));
  await tap('#test');await until('test request',()=>testNotifications===1);await until('test accepted',()=>evaluate('document.querySelector("#status").textContent.includes("不等于设备已经收到")'));
  checks.push('actual page requires explicit click, erases ticket fragment, registers simulated PushManager subscription through real local handler');
  const secondTicket=await createPushTicket(store,clock,'android');
  await evaluate("localStorage.setItem('qa-push-key',JSON.stringify(Array(65).fill(7)))");
  await cdp('Page.navigate',{url:local+'/push.html'+new URL(secondTicket.setupUrl).hash});
  await until('stale browser key',()=>evaluate("document.querySelector('#subscribe').textContent==='重新连接云端通知'&&!document.querySelector('#subscribe').disabled"));
  assert.ok(await evaluate("document.querySelector('#test').hidden&&document.querySelector('#unsubscribe').hidden"));
  assert.equal(await evaluate("Number(localStorage.getItem('qa-unsubscribes'))"),0);
  await tap('#subscribe');await until('explicit reconnect',()=>evaluate("document.querySelector('#status').textContent.includes('登记成功')"));
  assert.equal(await evaluate("Number(localStorage.getItem('qa-unsubscribes'))"),1);
  checks.push('initialization leaves an old applicationServerKey untouched; explicit reconnect rotates it once and checks the server receipt');
  // A second same-origin document replaces the receipt while this tab still holds
  // its original one. Even a scripted click on the now hidden control cannot delete it.
  const realReceipt=await evaluate("localStorage.getItem('fly-view:web-push-registration:v1')");
  const staleReceipt=JSON.stringify({...JSON.parse(realReceipt),revokeToken:'x'.repeat(43)});
  await evaluate(`(()=>{const other=document.createElement('iframe');other.src='about:blank';document.body.appendChild(other);other.contentWindow.localStorage.setItem('fly-view:web-push-registration:v1',${JSON.stringify(staleReceipt)});return true})()`);
  await until('stale controls disabled',()=>evaluate("document.querySelector('#unsubscribe').hidden"));
  await evaluate("document.querySelector('#unsubscribe').click()");
  await until('stale window prevented',()=>evaluate("document.querySelector('#error').textContent.includes('另一个窗口')"));
  assert.equal(await evaluate("localStorage.getItem('fly-view:web-push-registration:v1')"),staleReceipt);
  assert.equal(await evaluate("Number(localStorage.getItem('qa-unsubscribes'))"),1);
  assert.equal((await pushStatus(store,clock)).activeSubscriptions,1);
  await evaluate(`localStorage.setItem('fly-view:web-push-registration:v1',${JSON.stringify(realReceipt)})`);
  checks.push('a stale document cannot revoke a newer receipt or unsubscribe its browser endpoint');
  await cdp('Page.reload');await until('manage',()=>evaluate('document.querySelector("#unsubscribe")&&!document.querySelector("#unsubscribe").hidden'));
  assert.equal(await evaluate('window.__qaPermissionCalls'),0);await tap('#unsubscribe');await until('unregistered',async()=> (await pushStatus(store,clock)).activeSubscriptions===0);
  await until('confirmation off',()=>evaluate('document.querySelector("#status").textContent.includes("已关闭")'));checks.push('reload does not request permission; scoped unsubscribe removes server registration');
  await cdp('Page.navigate',{url:local+'/push.html#material=qa-private-material'});await until('arrival',()=>evaluate('document.querySelector("#arrival-view")&&!document.querySelector("#arrival-view").hidden'));
  assert.equal(await evaluate('document.querySelector("#open-native").getAttribute("href")'),'flyview://material?id=qa-private-material');
  assert.equal(await evaluate('document.querySelector("#open-web").getAttribute("href")'),'/?pushMaterial=qa-private-material');
  assert.equal(await evaluate('location.hash'),'');assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));await screenshot('03-open-in-native');
  checks.push('notification handoff offers credential-free native deep link without browser pairing, no mobile overflow');
  const report={ok:true,checks,requests,fixture:'simulated browser PushManager and local API; no real push provider or credentials used'};fs.writeFileSync(path.join(artifacts,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{ws?.close();browser?.kill();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));const resolved=path.resolve(profile);if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!path.basename(resolved).startsWith('fly-push-browser-'))throw Error('Unexpected profile path');try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200});}catch{}}
