import assert from 'node:assert/strict';
import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import ece from 'http_ece';
import { createPushHandler } from '../server/push-handler.mjs';
import { createMaterialsHandler } from '../server/materials-handler.mjs';
import { createPushTicket, registerPush, revokePush, notifyMaterialCommitted, validatePushSubscription, pushStatus, completePushSetup, updateNativePushPolicy, testPushSubscription } from '../server/web-push.mjs';

export function memoryStore() {
  const records = new Map(); let seq = 0;
  return {
    records,
    async readJson(key) { return records.has(key) ? structuredClone(records.get(key)) : null; },
    async createJson(key, value) { if(records.has(key))return {created:false,...structuredClone(records.get(key))}; const record={value:structuredClone(value),etag:`v${++seq}`};records.set(key,record);return {created:true,...structuredClone(record)}; },
    async replaceJson(key,value,etag) { if(records.get(key)?.etag!==etag)return {replaced:false};const record={value:structuredClone(value),etag:`v${++seq}`};records.set(key,record);return {replaced:true,...structuredClone(record)}; },
    async listHeads() { return {paths:[],hasMore:false}; },
  };
}
export function receiver(endpoint = 'https://fcm.googleapis.com/fcm/send/test-only-endpoint') {
  const privateKey=createECDH('prime256v1');privateKey.generateKeys();const authSecret=randomBytes(16);
  return {privateKey,authSecret,subscription:{endpoint,expirationTime:null,keys:{p256dh:privateKey.getPublicKey().toString('base64url'),auth:authSecret.toString('base64url')}}};
}

if (process.argv[1]?.endsWith('qa-web-push.mjs')) {
  const store=memoryStore(), storeFactory=()=>store, env={FLY_VIEW_DAILY_TASKS:'enabled',FLY_VIEW_SYNC_TOKEN:'synthetic-test-token-0000000001'};
  let clock=Date.parse('2026-12-02T00:00:00Z');
  const handler=createPushHandler({storeFactory,env,now:()=>clock}), origin='https://fly-view-personal.vercel.app';
  const request=(body,authorized=false,requestOrigin=origin)=>new Request(origin+'/api/push',{method:'POST',headers:{'Content-Type':'application/json',Origin:requestOrigin,...(authorized?{Authorization:`Bearer ${env.FLY_VIEW_SYNC_TOKEN}`}:{})},body:JSON.stringify(body)});
  const checks=[];
  assert.equal((await handler(request({action:'ticket'}))).status,401);
  const ticketResponse=await handler(request({action:'ticket'},true));assert.equal(ticketResponse.status,200);
  const ticketData=await ticketResponse.json(),ticket=new URLSearchParams(new URL(ticketData.setupUrl).hash.slice(1)).get('ticket');
  assert.ok(!JSON.stringify(ticketData).includes(env.FLY_VIEW_SYNC_TOKEN));assert.ok(!JSON.stringify(ticketData).includes('privateKey'));
  const vapid=store.records.get('web-push/vapid.json').value;assert.equal(ticketData.publicKey,vapid.publicKey);
  const rec=receiver();const registration=await handler(request({action:'subscribe',ticket,subscription:rec.subscription}));assert.equal(registration.status,200);const receipt=await registration.json();
  assert.deepEqual(await (await handler(request({action:'subscribe',ticket,subscription:rec.subscription}))).json(),receipt);
  const other=receiver('https://fcm.googleapis.com/fcm/send/other-endpoint');
  assert.equal((await handler(request({action:'subscribe',ticket,subscription:other.subscription}))).status,409);
  assert.equal((await handler(request({action:'subscribe',ticket,subscription:rec.subscription},false,'https://evil.example'))).status,403);
  const stale=await createPushTicket(store,clock-6*60_000);assert.equal((await handler(request({action:'subscribe',ticket:new URLSearchParams(new URL(stale.setupUrl).hash.slice(1)).get('ticket'),subscription:rec.subscription}))).status,410);
  checks.push('authenticated one-use ticket, five-minute expiry, same-subscription retry, trusted origin, no long credential transfer');
  for(const endpoint of ['http://fcm.googleapis.com/x','https://fcm.googleapis.com.evil.test/x','https://localhost/x','https://127.0.0.1/x','https://fcm.googleapis.com:444/x','https://user@fcm.googleapis.com/x','https://web.push.apple.com/x#secret'])assert.throws(()=>validatePushSubscription({...rec.subscription,endpoint},clock));
  assert.throws(()=>validatePushSubscription({...rec.subscription,keys:{...rec.subscription.keys,p256dh:Buffer.alloc(65,4).toString('base64url')}},clock));
  checks.push('outgoing endpoints allow only exact official HTTPS hosts; malformed encryption keys rejected');
  let requests=[];
  const fetchImpl=async(endpoint,options)=>{requests.push({endpoint,options});assert.equal(options.redirect,'error');return new Response(null,{status:201});};
  const material={id:'qa-private-material',revision:1,textEn:'PRIVATE BODY MUST NEVER ENTER THE NOTIFICATION',textZh:'私人示例正文不可进入通知',title:'Private title'};
  const sent=await Promise.all([notifyMaterialCommitted(material,{storeFactory,env,now:clock,fetchImpl}),notifyMaterialCommitted(material,{storeFactory,env,now:clock,fetchImpl})]);
  assert.equal(sent.reduce((sum,r)=>sum+r.sent,0),1);assert.equal(requests.length,1);
  const outgoing=requests[0].options;assert.equal(outgoing.headers['Content-Encoding'],'aes128gcm');
  const decoded=JSON.parse(ece.decrypt(outgoing.body,{version:'aes128gcm',privateKey:rec.privateKey,authSecret:rec.authSecret}));
  assert.deepEqual(decoded,{v:1,materialId:material.id,revision:1});
  assert.ok(!Buffer.from(outgoing.body).includes(Buffer.from('PRIVATE BODY')));
  const authorization=outgoing.headers.Authorization;const jwt=/t=([^, ]+)/.exec(authorization)[1];const [header,payload,signature]=jwt.split('.');
  assert.equal(JSON.parse(Buffer.from(header,'base64url')).alg,'ES256');assert.equal(JSON.parse(Buffer.from(payload,'base64url')).aud,'https://fcm.googleapis.com');
  const publicBytes=Buffer.from(vapid.publicKey,'base64url'), publicKey=createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:publicBytes.subarray(1,33).toString('base64url'),y:publicBytes.subarray(33).toString('base64url')}});
  assert.equal(verify('sha256',Buffer.from(`${header}.${payload}`),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url')),true);
  await notifyMaterialCommitted(material,{storeFactory,env,now:clock+100000,fetchImpl});assert.equal(requests.length,1);
  checks.push('actual aes128gcm payload decrypts to ID/revision only; VAPID signature valid; concurrent and repeat sends deduplicate');
  await notifyMaterialCommitted({...material,id:'daily-reading-2026-12-03'},{storeFactory,env,now:clock,fetchImpl});
  await notifyMaterialCommitted({...material,revision:2,deletedAt:new Date(clock).toISOString()},{storeFactory,env,now:clock,fetchImpl});
  await notifyMaterialCommitted({...material,revision:2,textEn:'',textZh:''},{storeFactory,env,now:clock,fetchImpl});assert.equal(requests.length,1);
  await notifyMaterialCommitted({...material,id:'daily-reading-2026-12-03'},{storeFactory,env,now:Date.parse('2026-12-02T23:30:00Z'),fetchImpl});assert.equal(requests.length,2);
  checks.push('future schedules, tombstones and empty content never notify; the same scheduled material sends once when due');
  const dailyReport={...material,id:'daily-report-2026-12-02'};
  const reportTime=Date.parse('2026-12-02T08:30:00Z');
  assert.equal((await notifyMaterialCommitted(dailyReport,{storeFactory,env,now:reportTime,fetchImpl})).sent,1);
  assert.equal((await notifyMaterialCommitted({...dailyReport,revision:2,textZh:'Updated synthetic statistics'},{storeFactory,env,now:reportTime+600000,fetchImpl})).skipped,1);
  assert.equal(requests.length,3);
  assert.equal((await notifyMaterialCommitted({...material,revision:2},{storeFactory,env,now:clock,fetchImpl})).sent,1);
  checks.push('same-day report revisions share their first delivery marker; ordinary material revisions remain independently deliverable');
  let releaseLease, signalSending;
  const leaseGate=new Promise(resolve=>{releaseLease=resolve;});
  const sendingStarted=new Promise(resolve=>{signalSending=resolve;});
  const leased={...material,id:'qa-active-lease'};
  const activeSend=notifyMaterialCommitted(leased,{storeFactory,env,now:clock,fetchImpl:async()=>{signalSending();await leaseGate;return new Response(null,{status:201});}});
  await sendingStarted;
  assert.equal((await notifyMaterialCommitted(leased,{storeFactory,env,now:clock+1000,fetchImpl})).failed,1);
  releaseLease();assert.equal((await activeSend).sent,1);
  checks.push('a queue call concurrent with an in-flight sender stays pending until that sender finishes');
  let failures=0;const failing=async()=>{failures++;return new Response(null,{status:503});};
  const retry={...material,id:'qa-retry'};
  assert.equal((await notifyMaterialCommitted(retry,{storeFactory,env,now:clock,fetchImpl:failing})).failed,1);
  const pendingRetry=await notifyMaterialCommitted(retry,{storeFactory,env,now:clock+60000,fetchImpl:failing});assert.equal(failures,1);assert.equal(pendingRetry.failed,1);assert.equal(pendingRetry.skipped,0);
  for(const minutes of [3,8,20,40])await notifyMaterialCommitted(retry,{storeFactory,env,now:clock+minutes*60000,fetchImpl:failing});assert.equal(failures,3);
  assert.equal((await notifyMaterialCommitted(retry,{storeFactory,env,now:clock+60*60000,fetchImpl:failing})).failed,0);assert.equal(failures,3);
  const gone=await notifyMaterialCommitted({...material,id:'qa-expired'},{storeFactory,env,now:clock,fetchImpl:async()=>new Response(null,{status:410})});assert.equal(gone.expired,1);assert.equal((await pushStatus(store)).activeSubscriptions,0);
  checks.push('early queue retries remain pending without a provider call; backoff stops after three attempts; expired provider subscription removed');
  const freshTicket=await createPushTicket(store,clock);const freshReceipt=await registerPush(store,{ticket:new URLSearchParams(new URL(freshTicket.setupUrl).hash.slice(1)).get('ticket'),subscription:other.subscription},clock);
  await assert.rejects(()=>revokePush(store,{...freshReceipt,revokeToken:randomBytes(32).toString('base64url')}));await revokePush(store,freshReceipt);await revokePush(store,freshReceipt);assert.equal((await pushStatus(store)).activeSubscriptions,0);
  checks.push('scoped revocation cannot read materials and is safely repeatable');
  const androidTicket=await createPushTicket(store,clock,'android');
  const androidReceipt=await registerPush(store,{ticket:new URLSearchParams(new URL(androidTicket.setupUrl).hash.slice(1)).get('ticket'),subscription:rec.subscription},clock);
  const completion=new URL(androidReceipt.completionUrl).searchParams.get('ticket');
  const policy={article:true,report:true,notificationsAllowed:true};
  assert.equal((await handler(request({action:'complete',ticket:completion,nativeDaily:policy}))).status,401);
  assert.deepEqual(await completePushSetup(store,{ticket:completion,nativeDaily:policy},clock),{browserRegistered:true,subscriptionId:androidReceipt.id});
  const daily={...material,id:'daily-reading-2026-12-02'};
  let delegatedSends=0;const delegatedFetch=async()=>{delegatedSends++;return new Response(null,{status:201});};
  await notifyMaterialCommitted(daily,{storeFactory,env,now:clock,fetchImpl:delegatedFetch});assert.equal(delegatedSends,0);
  await updateNativePushPolicy(store,androidReceipt.id,{...policy,notificationsAllowed:false},clock);
  await notifyMaterialCommitted(daily,{storeFactory,env,now:clock,fetchImpl:delegatedFetch});assert.equal(delegatedSends,1);
  await updateNativePushPolicy(store,androidReceipt.id,policy,clock);
  await notifyMaterialCommitted({...daily,id:'daily-reading-2026-12-01'},{storeFactory,env,now:clock+31*60000,fetchImpl:delegatedFetch});assert.equal(delegatedSends,2);
  let testDecoded;
  await testPushSubscription(store,androidReceipt,{now:clock,fetchImpl:async(_url,options)=>{testDecoded=JSON.parse(ece.decrypt(options.body,{version:'aes128gcm',privateKey:rec.privateKey,authSecret:rec.authSecret}));return new Response(null,{status:201});}});
  assert.deepEqual(testDecoded,{v:1,kind:'test'});
  await assert.rejects(()=>testPushSubscription(store,androidReceipt,{now:clock+1000}),error=>error.status===429);
  checks.push('verified native handoff delegates only fresh permitted daily alerts; denied/stale state falls back; test sends target only their own browser');
  let committed;
  const materials=createMaterialsHandler({storeFactory,env,notify:async material=>{committed=material;throw Error('synthetic provider failure');}});
  const full={...material,title:'Public synthetic fixture',category:'general',kind:'article',terms:[],summary:'',createdAt:new Date(clock).toISOString(),updatedAt:new Date(clock).toISOString(),source:'desktop'};
  const response=await materials(new Request(origin+'/api/materials',{method:'POST',headers:{Authorization:`Bearer ${env.FLY_VIEW_SYNC_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({material:full,baseRevision:0})}));assert.equal(response.status,200);assert.equal(committed.id,material.id);
  checks.push('notification failure does not falsify successful material persistence');
  const listeners={}, notifications=[], opened=[];
  const context={self:{location:{origin},addEventListener:(name,callback)=>{listeners[name]=callback;},registration:{showNotification:async(title,options)=>notifications.push({title,options})},clients:{openWindow:async url=>opened.push(url)}},URL,Response,Number,console};
  vm.runInNewContext(fs.readFileSync('apps/reader/public/sw.js','utf8'),context);
  let work;listeners.push({data:{json:()=>decoded},waitUntil:promise=>{work=promise;}});await work;assert.equal(notifications.length,1);assert.ok(!JSON.stringify(notifications).includes('PRIVATE BODY'));
  listeners.notificationclick({notification:{data:{materialId:material.id},close(){}},waitUntil:promise=>{work=promise;}});await work;assert.equal(opened[0],'/push.html#material=qa-private-material');
  listeners.notificationclick({notification:{data:{materialId:'https://evil.test'},close(){}},waitUntil:promise=>{work=promise;}});assert.equal(opened.length,1);
  checks.push('service worker shows only generic copy and opens a validated same-origin deep-link handoff');
  console.log(JSON.stringify({ok:true,checks},null,2));
}
