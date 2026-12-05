// Real isolated Chromium + IndexedDB; only Android transport is synthetic.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { build } from 'esbuild';
const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(fs.existsSync);
if (!browser) throw new Error('Chromium required.');
const native = `
export const supportsNativeBackgroundSync=()=>true;
export const readNativeBackgroundInbox=async()=>{window.__native.reads++;return structuredClone(window.__native.inbox);};
export const ackNativeBackgroundInbox=async id=>{window.__native.acks.push(id);if(window.__native.inbox.batchId===id)window.__native.inbox={materials:[],materialReceipts:[],activityReceipts:[],batchId:null};};
export const stageNativeBackgroundSync=async state=>window.__native.staged.push(structuredClone(state));
export const requestNativeBackgroundSync=async()=>{window.__native.requests++;};
export const listenNativeBackgroundSync=async listener=>{window.__native.listener=listener;return{remove:async()=>{window.__native.listener=null;}};};`;
const bundle = await build({stdin:{contents:`export * from './apps/reader/src/lib/backgroundSyncBridge.ts';export * from './apps/reader/src/lib/personalLibrary.ts';export * from './apps/reader/src/lib/learningActivity.ts';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',plugins:[{name:'native-transport-fixture',setup(api){api.onResolve({filter:/nativeBackgroundSync$/},()=>({path:'native-fixture',namespace:'fixture'}));api.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:native,loader:'js'}));}}]});
const tests = `
import * as api from '/bundle.js';
const results=[],assert=(x,m)=>{if(!x)throw new Error(m);};
const test=async(name,run)=>{try{await run();results.push({name,ok:true});}catch(e){results.push({name,ok:false,error:e.message});}};
const until=async(fn)=>{for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,10));}throw new Error('Timed out');};
const at='2026-12-02T03:00:00.000Z';
const material=(id,changes={})=>({id,title:'Synthetic private reading',category:'general',kind:'article',textEn:'We make room for a quiet walk.',textZh:'',terms:[],summary:'',createdAt:at,updatedAt:at,revision:1,source:'desktop',...changes});
const empty=()=>({materials:[],materialReceipts:[],activityReceipts:[],batchId:null});
window.__native={inbox:empty(),reads:0,acks:[],staged:[],requests:0};
const deliver=(value)=>{window.__native.inbox={...empty(),batchId:crypto.randomUUID(),...value};};
const savedConnection=JSON.stringify({endpoint:'https://fly-view-personal.vercel.app',token:'synthetic-native-only-token'});
await test('unpaired app does not drain or trust a stale native inbox',async()=>{
 deliver({materials:[material('unpaired')]});await api.mergeNativeBackgroundInbox();assert(window.__native.reads===0,'unpaired inbox was read');assert((await api.listPersonalMaterials()).length===0,'unpaired data imported');
 sessionStorage.setItem('fly-view:online-connection:v1',savedConnection);
});
await test('offline background delivery is durably saved before batch acknowledgement',async()=>{
 Object.defineProperty(navigator,'onLine',{configurable:true,value:false});deliver({materials:[material('cached')]});const id=window.__native.inbox.batchId;
 const result=await api.mergeNativeBackgroundInbox();assert(result.applied===1,'cached material missing');assert((await api.listPersonalMaterials()).some(x=>x.id==='cached'),'IDB copy missing');assert(window.__native.acks.includes(id),'batch not acknowledged');
});
await test('old upload receipt advances its base without clearing a newer offline edit',async()=>{
 const first=await api.savePersonalMaterial(material('offline-edit'));const second=await api.savePersonalMaterial({...first,title:'A newer offline edit'});
 deliver({materials:[first],materialReceipts:[{id:first.id,revision:first.revision,material:first}]});await api.mergeNativeBackgroundInbox();
 const pending=(await api.listPendingMaterials()).find(x=>x.id===first.id);assert(pending?.revision===second.revision&&pending.baseRevision===first.revision,'newer revision was lost or incorrectly acknowledged');assert(!(await api.listMaterialConflicts()).some(x=>x.id===first.id),'known ancestor caused false conflict');
});
await test('a pending local deletion is never revived by the old background snapshot',async()=>{
 await api.applyRemoteMaterials([material('delete-me')]);await api.deletePersonalMaterial('delete-me');deliver({materials:[material('delete-me')]});await api.mergeNativeBackgroundInbox();
 assert(!(await api.listPersonalMaterials()).some(x=>x.id==='delete-me'),'deleted item revived');assert((await api.listPendingMaterials()).find(x=>x.id==='delete-me')?.deletedAt,'deletion no longer pending');
});
await test('same-revision receipt with different content cannot clear pending work',async()=>{
 const mine=await api.savePersonalMaterial(material('receipt-conflict'));const other={...mine,textEn:'Different text from another editor.'};
 deliver({materials:[other],materialReceipts:[{id:mine.id,revision:mine.revision,material:other}]});await api.mergeNativeBackgroundInbox();
 assert((await api.listPendingMaterials()).some(x=>x.id===mine.id),'mismatched receipt cleared pending');assert((await api.listMaterialConflicts()).some(x=>x.id===mine.id),'remote conflict not retained');
});
await test('statistics receipts acknowledge only this device and leave later evidence pending',async()=>{
 await api.recordReadingContact([JSON.stringify(['personal-cached','1','ch01','body',0])],4,new Date(at));const old=await api.getLocalLearningActivity('2026-12-02');
 await api.recordReadingContact([],4,new Date('2026-12-02T03:00:10Z'));const latest=await api.getLocalLearningActivity('2026-12-02');
 deliver({activityReceipts:[{day:old.day,deviceId:'other-device',revision:latest.revision}]});await api.mergeNativeBackgroundInbox();assert((await api.listPendingLearningActivity()).length===1,'another device acknowledged local evidence');
 deliver({activityReceipts:[{day:old.day,deviceId:old.deviceId,revision:old.revision}]});await api.mergeNativeBackgroundInbox();assert((await api.listPendingLearningActivity())[0]?.revision===latest.revision,'old receipt cleared later evidence');
 deliver({activityReceipts:[{day:old.day,deviceId:old.deviceId,revision:latest.revision}]});await api.mergeNativeBackgroundInbox();assert((await api.listPendingLearningActivity()).length===0,'matching receipt not acknowledged');
});
await test('invalid background batch stays available for retry without partial import',async()=>{
 const count=window.__native.acks.length;deliver({materials:[material('must-not-partially-import'),{id:'invalid'}]});let failed=false;try{await api.mergeNativeBackgroundInbox();}catch{failed=true;}
 assert(failed&&window.__native.acks.length===count&&window.__native.inbox.batchId,'invalid batch acknowledged');assert(!(await api.listPersonalMaterials()).some(x=>x.id==='must-not-partially-import'),'invalid batch partially imported');window.__native.inbox=empty();
});
await test('committed material and statistics queues reach native staging promptly and deduplicate',async()=>{
 const stop=api.startNativeBackgroundQueue(()=>{});
 try{await until(()=>window.__native.staged.length>0);const prior=window.__native.staged.length;
  const m=await api.savePersonalMaterial(material('stage-now'));await api.recordReadingContact([],4,new Date('2026-12-02T03:00:20Z'));
  await until(()=>window.__native.staged.some(s=>s.materials.some(x=>x.material.id===m.id)&&s.activities.length>0));
  const current=window.__native.staged.length;window.dispatchEvent(new Event(api.personalLibraryChangedEvent));await new Promise(r=>setTimeout(r,200));assert(window.__native.staged.length===current,'unchanged state restaged in a loop');
  assert(current>prior&&window.__native.requests>0,'durable queues were not scheduled');
  sessionStorage.removeItem('fly-view:online-connection:v1');await api.savePersonalMaterial(material('after-disconnect'));await new Promise(r=>setTimeout(r,200));assert(window.__native.staged.length===current,'disconnected work staged');
 }finally{stop();}
});
await fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ok:results.every(r=>r.ok),mocked:'Android transport only; real Chromium IndexedDB',tests:results})});`;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'fly-view-background-test-'));
let finish;const outcome=new Promise(resolve=>{finish=resolve;});
const server=http.createServer((req,res)=>{if(req.url==='/result'&&req.method==='POST'){const chunks=[];req.on('data',x=>chunks.push(x));req.on('end',()=>{try{finish(JSON.parse(Buffer.concat(chunks)));res.end('ok');}catch{res.writeHead(400).end();}});}else if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text);}else if(req.url==='/tests.js'){res.setHeader('Content-Type','text/javascript');res.end(tests);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Background inbox tests</title><script type="module" src="/tests.js"></script>');}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking',`--user-data-dir=${profile}`,`http://127.0.0.1:${server.address().port}/`],{windowsHide:true,stdio:'ignore'});
const timer=setTimeout(()=>finish({ok:false,error:'Background inbox browser test timed out'}),30000);
const report=await outcome;clearTimeout(timer);child.kill();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
if(path.dirname(path.resolve(profile))!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('fly-view-background-test-'))throw new Error('Unsafe temporary profile');
try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
console.log(JSON.stringify(report,null,2));process.exitCode=report.ok?0:1;
