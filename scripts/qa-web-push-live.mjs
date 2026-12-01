// Explicitly gated live delivery check. Only its temporary browser subscribes.
// Never publish materials, print credentials, or reuse a personal browser profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
if (process.env.FLY_QA_LIVE_PUSH !== 'yes') throw Error('Set FLY_QA_LIVE_PUSH=yes only after the authorized production release.');
const configIndex=process.argv.indexOf('--config');
if(configIndex<0||!process.argv[configIndex+1])throw Error('A private --config file is required.');
const configPath=path.resolve(process.argv[configIndex+1]);
const configRelative=path.relative(process.cwd(),configPath);
assert.ok(configRelative.startsWith('..'+path.sep)||path.isAbsolute(configRelative),'Keep the private connection configuration outside the repository.');
const config=JSON.parse(fs.readFileSync(configPath,'utf8').replace(/^\uFEFF/,''));
const pendingCleanup=path.join(path.dirname(configPath),'web-push-test-cleanup.json');
const origin='https://fly-view-personal.vercel.app';
assert.equal(config.endpoint.replace(/\/+$/,''),origin);
assert.ok(typeof config.token==='string'&&config.token.length>=16);
const executable=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium'].filter(Boolean).find(fs.existsSync);
assert.ok(executable,'Chromium is required');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'fly-live-push-'));
const output=path.resolve('.qa/live-web-push');fs.mkdirSync(output,{recursive:true});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let browser,ws,cdp,evaluate,receipt,setup,workerSession,phase='setup-ticket';
const report={ok:false,testKind:'closed-site-pages',temporaryProfile:true,browser:path.basename(executable),ticketIssued:false,setupReady:false,permissionGranted:false,browserSubscribed:false,flyPagesClosedBeforeSend:false,testAccepted:false,browserNotificationObserved:false,osToastObserved:false,serverRegistrationRemoved:false,localSubscriptionRemoved:false,privateMaterialsWritten:false};
async function api(body,authenticated=false){const response=await fetch(origin+'/api/push',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Origin:origin,...(authenticated?{Authorization:`Bearer ${config.token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});const result=await response.json();if(!response.ok){const error=Error('Push API operation failed');error.code=result.error?.code;throw error;}return result;}
const until=async(label,check,ms=45000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await check())return;await sleep(250);}const error=Error(label);error.code='browser_timeout';throw error;};
try{
  if(fs.existsSync(pendingCleanup)){const pending=JSON.parse(fs.readFileSync(pendingCleanup,'utf8'));await api({action:'unsubscribe',id:pending.id,revokeToken:pending.revokeToken});fs.unlinkSync(pendingCleanup);}
  setup=await api({action:'ticket',source:'browser'},true);report.ticketIssued=true;
  const parsed=new URL(setup.setupUrl);assert.equal(parsed.origin,origin);assert.equal(parsed.pathname,'/push.html');
  browser=spawn(executable,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
  await until('browser startup',()=>fs.existsSync(path.join(profile,'DevToolsActivePort')),15000);
  const port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0],pages=await(await fetch(`http://127.0.0.1:${port}/json`)).json();
  ws=new WebSocket(pages.find(page=>page.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  let seq=0;const pending=new Map();ws.addEventListener('message',event=>{const message=JSON.parse(event.data),job=pending.get(message.id);if(job){pending.delete(message.id);clearTimeout(job.timer);message.error?job.reject(Error('Browser protocol error')):job.resolve(message.result);}});
  cdp=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject,timer:setTimeout(()=>reject(Error('Browser protocol timeout')),25000)});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
  evaluate=async expression=>{const result=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(result.exceptionDetails)throw Error('Browser evaluation failed');return result.result.value;};
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Browser.grantPermissions',{permissions:['notifications'],origin});
  report.permissionGranted=true;
  phase='service-worker';await cdp('Page.navigate',{url:setup.setupUrl});
  await until('push setup ready',async()=>{
    const state=await evaluate('({ready:Boolean(document.querySelector("#subscribe")&&!document.querySelector("#subscribe").disabled),failed:Boolean(document.querySelector("#error")&&!document.querySelector("#error").hidden)})');
    if(state.failed){const error=Error('Setup page could not initialize');error.code='setup_not_ready';throw error;}return state.ready;
  });
  report.setupReady=true;report.permissionGranted=await evaluate('Notification.permission==="granted"');assert.equal(await evaluate('location.hash'),'');
  const worker=await evaluate('navigator.serviceWorker.getRegistration("/push.html").then(r=>({scriptPath:new URL(r.active.scriptURL).pathname,scopePath:new URL(r.scope).pathname}))');
  report.worker=worker;assert.equal(worker.scriptPath,'/push-worker.js');assert.equal(worker.scopePath,'/push.html');
  phase='real-push-manager';await evaluate('document.querySelector("#subscribe").click()');
  await until('real subscription',async()=>{
    receipt=await evaluate('JSON.parse(localStorage.getItem("fly-view:web-push-registration:v1")||"null")');
    if(receipt)return true;
    if(await evaluate('Boolean(document.querySelector("#error")&&!document.querySelector("#error").hidden)')){const error=Error('Browser push service did not register');error.code='push_service_registration_failed';throw error;}
    return false;
  },60000);
  report.browserSubscribed=true;
  phase='close-site-pages';await cdp('Page.navigate',{url:'about:blank'});
  await until('site page closed',()=>evaluate('location.href==="about:blank"'));
  const sitePages=async()=>((await cdp('Target.getTargets')).targetInfos).filter(target=>target.type==='page'&&target.url.startsWith(origin+'/')).length;
  report.openFlyPagesAtSend=await sitePages();assert.equal(report.openFlyPagesAtSend,0);report.flyPagesClosedBeforeSend=true;
  phase='scoped-test';await api({action:'test',...receipt});report.testAccepted=true;
  // Attach only after sending. No FLY page or page script is present to receive
  // the message; inspect the real independent background worker directly.
  phase='background-delivery';await until('background worker notification received',async()=>{
    const targets=(await cdp('Target.getTargets')).targetInfos;
    const target=targets.find(value=>value.type==='service_worker'&&value.url===origin+'/push-worker.js');
    if(!target)return false;
    try{
      if(!workerSession)workerSession=(await cdp('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
      const result=await cdp('Runtime.evaluate',{expression:'Promise.all([self.registration.getNotifications({tag:"fly-view-push-test"}),self.clients.matchAll({type:"window",includeUncontrolled:true})]).then(([items,clients])=>({notifications:items.map(n=>({title:n.title,tag:n.tag,kind:n.data?.kind})),windowClients:clients.length}))',awaitPromise:true,returnByValue:true},workerSession);
      if(result.exceptionDetails)throw Error('Worker evaluation failed');
      const evidence=result.result.value;if(!evidence.notifications.length)return false;
      assert.equal(evidence.windowClients,0);report.workerWindowClientsAtReceipt=0;report.notificationEvidence=evidence.notifications;return true;
    }catch{workerSession=undefined;return false;}
  },60000);
  report.openFlyPagesAtReceipt=await sitePages();assert.equal(report.openFlyPagesAtReceipt,0);
  report.browserNotificationObserved=true;report.receiptMethod='service-worker-cdp';
  report.ok=true;
}catch(error){report.failure={phase,code:typeof error.code==='string'?error.code:'check_failed'};if(evaluate){try{const diagnostic=await evaluate('(async()=>({message:document.querySelector("#error")?.textContent||"",workers:await navigator.serviceWorker.getRegistrations().then(rs=>rs.map(r=>({active:r.active?.state,installing:r.installing?.state,waiting:r.waiting?.state}))) }))()');report.failure.browserMessage=String(diagnostic.message).replace(/https?:\/\/\S+/g,'[url]').replace(/[A-Za-z0-9_-]{40,}/g,'[redacted]').slice(0,300);report.failure.workers=diagnostic.workers;if(await evaluate('location.hash===""&&Boolean(document.querySelector("#status"))')){const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,'temporary-browser-failure.png'),Buffer.from(shot.data,'base64'));}}catch{}}}
finally{
  // If the server committed but the response was lost, replay the same still-
  // valid ticket to recover this profile's scoped revocation credential.
  if(!receipt&&evaluate&&setup){try{const subscription=await evaluate('navigator.serviceWorker.getRegistration("/push.html").then(r=>r?.pushManager.getSubscription()).then(s=>s?.toJSON()??null)');if(subscription)receipt=await api({action:'subscribe',ticket:new URLSearchParams(new URL(setup.setupUrl).hash.slice(1)).get('ticket'),subscription});}catch{}}
  if(receipt){for(let attempt=0;attempt<3&&!report.serverRegistrationRemoved;attempt++){try{await api({action:'unsubscribe',id:receipt.id,revokeToken:receipt.revokeToken});report.serverRegistrationRemoved=true;}catch{await sleep(800);}}if(!report.serverRegistrationRemoved){report.cleanupRequired=true;fs.writeFileSync(pendingCleanup,JSON.stringify({id:receipt.id,revokeToken:receipt.revokeToken}));}}
  // Reopen only after the no-page notification evidence has been recorded, so
  // local storage and the browser subscription can be removed normally.
  if(evaluate&&report.flyPagesClosedBeforeSend){try{await cdp('Page.navigate',{url:origin+'/push.html'});await until('cleanup page reopened',()=>evaluate('location.origin==="https://fly-view-personal.vercel.app"&&document.readyState!=="loading"'));report.reopenedOnlyForCleanup=true;}catch{}}
  if(evaluate){try{report.localSubscriptionRemoved=await evaluate('navigator.serviceWorker.getRegistration("/push.html").then(async r=>{if(r){for(const n of await r.getNotifications())n.close();const s=await r.pushManager.getSubscription();if(s)await s.unsubscribe();}localStorage.removeItem("fly-view:web-push-registration:v1");return true})');}catch{}}
  ws?.close();browser?.kill();if(browser)await Promise.race([new Promise(resolve=>browser.once('exit',resolve)),sleep(1500)]);const resolved=path.resolve(profile);
  if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!path.basename(resolved).startsWith('fly-live-push-'))throw Error('Unexpected temporary profile path');
  try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:10,retryDelay:200});}catch{}
  report.temporaryProfileRemoved=!fs.existsSync(resolved);
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  fs.writeFileSync(path.join(output,'report-background.json'),JSON.stringify(report,null,2));
  if(!report.ok||report.cleanupRequired)process.exitCode=1;
}
