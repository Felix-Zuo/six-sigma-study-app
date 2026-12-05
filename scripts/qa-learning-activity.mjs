import { ApiError } from "../server/personal-material.mjs";
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {build} from 'esbuild';
import {IDBFactory} from 'fake-indexeddb';
import {createLearningActivityHandler} from '../server/learning-activity-handler.mjs';
import {createBlobObjectStore} from '../server/blob-material-store.mjs';
import {createLearningActivityRepository} from '../server/learning-activity-store.mjs';
import {validateLearningActivity,summarizeLearningActivity} from '../server/learning-activity-schema.mjs';
import {readLearningActivity} from './read-learning-activity.mjs';

const checks=[];
const test=async(name,run)=>{await run();checks.push(name);};
globalThis.indexedDB=new IDBFactory();globalThis.window=new EventTarget();
const local=new Map();globalThis.localStorage={getItem:key=>local.get(key)??null,setItem:(key,value)=>local.set(key,value)};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
const compile=async(entry,plugins=[])=>{const result=await build({entryPoints:[entry],bundle:true,write:false,format:'esm',platform:'node',plugins});return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);};
const activity=await compile('apps/reader/src/lib/learningActivity.ts');
const start=new Date('2026-12-02T01:00:00.000Z'),later=new Date('2026-12-02T01:10:00.000Z');
let baseline,current;
await test('Shanghai day boundary and absent data remain distinct',async()=>{
  assert.equal(activity.shanghaiDay('2026-12-01T15:59:59.999Z'),'2026-12-01');assert.equal(activity.shanghaiDay('2026-12-01T16:00:00.000Z'),'2026-12-02');
  assert.equal(await activity.getLocalLearningActivity('2026-12-02'),null);
  await activity.captureLearningVocabulary([],start,false);baseline=await activity.getLocalLearningActivity('2026-12-02');assert.equal(baseline.vocabulary,null);assert.equal(baseline.collectionStartedAt,start.toISOString());
});
await test('transactional concurrent reading deduplicates positions and overlapping device seconds',async()=>{
  await Promise.all([activity.recordReadingContact(['local-book/one'],5,later),activity.recordReadingContact(['local-book/one','local-book/two'],5,later)]);
  const value=await activity.getLocalLearningActivity('2026-12-02');assert.equal(value.reading.visibleEnglishWordPositions,2);assert.equal(value.reading.contactSeconds,5);assert.ok(!JSON.stringify(value).includes('local-book'));
});
await test('English article and chapter counts use local source identities only',async()=>{
  await activity.recordReadingContact([JSON.stringify(['personal-test','v1','chapter-a','section','block',0]),JSON.stringify(['personal-test','v1','chapter-a','section','block',1]),JSON.stringify(['public-book','v1','chapter-a','section','block',0]),JSON.stringify(['public-book','v1','chapter-b','section','block',0])],1,later);
  const value=await activity.getLocalLearningActivity('2026-12-02');assert.equal(value.reading.englishArticleCount,1);assert.equal(value.reading.englishChapterCount,2);assert.ok(!JSON.stringify(value).includes('public-book'));
});
const event=(outcome,at='2026-12-02T01:05:00.000Z')=>({outcome,reviewedAt:at,scheduledAt:'2026-12-02T02:00:00.000Z'});
const term=(id,text,kind='word',history=[])=>({id,term:text,entryKind:kind,nextReviewAt:'2026-12-02T01:00:00.000Z',reviewHistory:history,sourceText:'PRIVATE SOURCE MUST NEVER LEAVE',contextExplanation:'PRIVATE NOTE MUST NEVER LEAVE'});
const terms=[term('one','example','word',[event('again')]),term('two','work around','phrase',[event('fuzzy')]),term('three','remember','word',[event('remembered')]),term('old','older','word',[event('again','2026-12-02T00:00:00.000Z')]),term('bad','https://private.example/path'),...Array.from({length:9},(_,i)=>term(`extra${i}`,`word ${String.fromCharCode(97+i)}`,'phrase'))];
await test('persisted FSRS ratings are counted once, old history not fabricated as newly observed',async()=>{
  await activity.captureLearningVocabulary(terms,later);await activity.captureLearningVocabulary(terms,later);current=await activity.getLocalLearningActivity('2026-12-02');
  assert.deepEqual(current.reviews.word,{again:1,fuzzy:0,remembered:1});assert.deepEqual(current.reviews.phrase,{again:0,fuzzy:1,remembered:0});assert.equal(current.vocabulary.dueNow,terms.length);
  assert.equal(current.focusTerms.length,6);assert.equal(current.focusTerms[0].state,'again');assert.ok(current.focusTerms.every(item=>!item.term.includes('https')));
  assert.ok(!JSON.stringify(current).includes('PRIVATE'));assert.ok(!JSON.stringify(current).includes('reviewKeys'));
});
await test('older acknowledgements preserve later pending revisions',async()=>{
  await activity.acknowledgeLearningActivity(current.day,current.revision-1);assert.equal((await activity.listPendingLearningActivity()).length,1);
  await activity.acknowledgeLearningActivity(current.day,current.revision);assert.equal((await activity.listPendingLearningActivity()).length,0);
  await activity.recordReadingContact(['three'],1,later);assert.equal((await activity.listPendingLearningActivity()).length,1);
});
await test('corrupt vocabulary and day rollover preserve uncertainty and device identity',async()=>{
  assert.equal(activity.vocabularyStorageReadable(),false);local.set('six-sigma-study:vocab:v1','{broken');assert.equal(activity.vocabularyStorageReadable(),false);
  await activity.captureLearningVocabulary([],new Date('2026-12-02T16:00:00.000Z'),false);const next=await activity.getLocalLearningActivity('2026-12-03');assert.equal(next.vocabulary,null);assert.equal(next.deviceId,current.deviceId);assert.equal(next.reading.contactSeconds,0);
  assert.equal((await activity.getLocalLearningActivity('2026-12-02')).reviews.word.again,1);
});
const mockBlob=()=>{
  const records=new Map();let seq=0;let fail=false;
  return {records,setFail:value=>{fail=value;},sdk:{
    async get(key,options){assert.equal(options.access,'private');assert.equal(options.useCache,false);if(fail)throw new Error('PRIVATE UPSTREAM SECRET');const entry=records.get(key);return entry?{statusCode:200,stream:new Response(entry.body).body,blob:{size:Buffer.byteLength(entry.body),etag:`W/${entry.etag}`}}:null;},
    async head(key){return {etag:records.get(key)?.etag};},
    async put(key,body,options){assert.equal(options.access,'private');assert.equal(options.contentType,'application/json');const prior=records.get(key);if(!options.allowOverwrite&&prior)throw new Error('occupied');if(options.allowOverwrite&&prior?.etag!==options.ifMatch)throw new Error('CAS');const etag=`"v${++seq}"`;records.set(key,{body,etag});return {etag};},
    async list(options){assert.ok(options.prefix.startsWith('learning-activity/'));const names=[...records.keys()].filter(key=>key.startsWith(options.prefix)).sort();const begin=Number(options.cursor||0),batch=names.slice(begin,begin+2);return {blobs:batch.map(pathname=>({pathname})),hasMore:begin+batch.length<names.length,cursor:String(begin+batch.length)};}
  }};
};
const mock=mockBlob(),token='test-activity-token-not-a-real-secret',env={FLY_VIEW_SYNC_TOKEN:token};
const store=createBlobObjectStore({sdk:mock.sdk,env}),clock=()=>new Date('2026-12-03T16:00:00.000Z');
const handler=createLearningActivityHandler({env,storeFactory:()=>store,clock});
const repository=createLearningActivityRepository(store,clock);
const request=(method,body,authorization=`Bearer ${token}`,suffix='?date=2026-12-02')=>new Request(`https://fly-view-personal.vercel.app/api/learning-activity${suffix}`,{method,headers:{...(authorization?{Authorization:authorization}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
await test('API requires auth and does not accept private source fields',async()=>{
  assert.equal((await handler(request('GET',null,''))).status,401);assert.equal(mock.records.size,0);
  assert.equal((await handler(request('POST',{...current,sourceText:'PRIVATE'}))).status,400);
  assert.equal((await handler(request('POST',{...current,reading:{...current.reading,text:'PRIVATE'}}))).status,400);
  assert.equal((await handler(request('POST',{...current,timeZone:'UTC'}))).status,400);
  assert.equal((await handler(request('GET',null,`Bearer ${token}`,'?date=../../escape'))).status,400);
});
await test('private day/device snapshots are idempotent, CAS protected and monotonic',async()=>{
  assert.equal((await handler(request('POST',current))).status,200);const size=mock.records.size;
  assert.equal((await(await handler(request('POST',current))).json()).idempotent,true);assert.equal(mock.records.size,size);
  const next={...current,revision:current.revision+1,reading:{...current.reading,contactSeconds:20}};
  await repository.put(next);assert.equal((await repository.put(current)).currentRevision,next.revision);
  await assert.rejects(()=>repository.put({...next,reading:{...next.reading,contactSeconds:21}}),error=>error.status===409);
  await assert.rejects(()=>repository.put({...next,revision:next.revision+1,reading:{...next.reading,contactSeconds:1}}),error=>error.status===409);
  await Promise.all([repository.put({...next,revision:next.revision+1}),repository.put({...next,revision:next.revision+1})]);
  const second={...next,deviceId:'another-device-00000001',revision:1};await repository.put(second);
  const report=await repository.get(current.day);assert.equal(report.devices.length,2);assert.equal(report.totals.readingContactSeconds,40);
  assert.equal(report.coverage.complete,false);assert.equal(report.coverage.staleDeviceCount,2);assert.equal(report.availability,'partial');
});
await test('missing days, unavailable vocabulary, and unknown coverage never become no-learning claims',async()=>{
  const empty=await repository.get('2026-12-03');assert.equal(empty.availability,'no-data');assert.equal(empty.totals,null);assert.equal(empty.missingDevices.length,2);
  const report=summarizeLearningActivity(current.day,[{snapshot:{...current,vocabulary:null,focusTerms:[]},receivedAt:clock().toISOString()}],[],clock());assert.equal(report.totals.dueAtLastObservation,null);
  mock.setFail(true);const response=await handler(request('GET'));assert.equal(response.status,503);assert.ok(!(await response.text()).includes('SECRET'));mock.setFail(false);
});
await test('server accepts the exact client whitelist and rejects future clocks',async()=>{
  assert.deepEqual(validateLearningActivity(current,clock()),current);
  assert.throws(()=>validateLearningActivity({...current,observedThroughAt:'2027-12-02T01:10:00.000Z'},clock()));
  assert.throws(()=>validateLearningActivity({...current,focusTerms:[{...current.focusTerms[0],exampleEn:'PRIVATE'}]},clock()));
});
await test('read-only CLI bridge uses private config and distinguishes no-data from request failure',async()=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'fly-view-activity-cli-'));const filename=path.join(folder,'config.json');
  try{await fs.writeFile(filename,JSON.stringify({endpoint:'https://fly-view-personal.vercel.app',token}));
    const report=await readLearningActivity({date:'2026-12-03',configPath:filename,fetchImpl:async(url,init)=>{assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,`Bearer ${token}`);return handler(new Request(url,init));}});
    assert.equal(report.availability,'no-data');assert.ok(!JSON.stringify(report).includes(token));
    await assert.rejects(()=>readLearningActivity({date:'2026-12-03',configPath:filename,fetchImpl:async()=>new Response('',{status:503})}),/unavailable/);
  }finally{if(path.dirname(path.resolve(folder))===path.resolve(os.tmpdir())&&path.basename(folder).startsWith('fly-view-activity-cli-'))await fs.rm(folder,{recursive:true,force:true});}
});
await test('confirmed migration gaps preserve old markers, accept real observations and never double count restored snapshots', async()=>{
  const mock=mockBlob();
  const original=createBlobObjectStore({sdk:mock.sdk,env});
  const device=current.deviceId,other='old-missing-device-0001',day=current.day;
  const registered='learning-activity/devices/'+device+'.json', daily='learning-activity/daily/'+day+'/'+device+'.json';
  const unknownRegistry='learning-activity/devices/'+other+'.json';
  const markers=new Set([registered,daily,unknownRegistry]);
  const recoveryStore={
    readJson(path){if(markers.has(path))throw new ApiError(503,'storage_unrecovered','Unknown historical record');return original.readJson(path);},
    createJson(path,value){assert.ok(!markers.has(path),'never overwrite an old unread record');return original.createJson(path,value);},
    replaceJson(path,value,etag){assert.ok(!markers.has(path));return original.replaceJson(path,value,etag);},
    async listPaths(prefix){return [...new Set([...(await original.listPaths(prefix)),...[...markers].filter(path=>path.startsWith(prefix))])].sort();}
  };
  const migrated=createLearningActivityRepository(recoveryStore,clock);
  const before=await migrated.get(day);
  assert.equal(before.totals,null);assert.equal(before.coverage.complete,false);assert.equal(before.missingDevices.length,2);
  assert.ok(before.missingDevices.every(row=>row.lastObservedAt===null&&row.collectionStartedAt===null));
  const submitted={...current,revision:3};
  await Promise.all([migrated.put(submitted),migrated.put(submitted)]);
  assert.equal((await migrated.put(submitted)).idempotent,true);assert.equal(markers.size,3);
  assert.equal((await migrated.get(day)).missingDevices[0].deviceId,other);
  const laterDay={...current,day:'2026-12-03',revision:1,coverageStartAt:'2026-12-03T00:02:00.000Z',observedThroughAt:'2026-12-03T02:00:00.000Z',vocabulary:null,focusTerms:[]};
  await migrated.put(laterDay);
  const laterSummary=await migrated.get(laterDay.day);assert.equal(laterSummary.coverage.deviceCount,1);assert.equal(laterSummary.coverage.knownDeviceCount,2);assert.equal(laterSummary.missingDevices.length,1);
  await assert.rejects(()=>migrated.put({...laterDay,collectionStartedAt:'2026-11-30T00:00:00.000Z'}),error=>error.code==='activity_device_conflict');
  // Restore older authoritative records without deleting the follow-up stream.
  markers.delete(daily);markers.delete(registered);
  await original.createJson(registered,{deviceId:device,collectionStartedAt:current.collectionStartedAt,lastObservedAt:current.observedThroughAt});
  await original.createJson(daily,{snapshot:{...current,revision:1},receivedAt:clock().toISOString()});
  let merged=await migrated.get(day);
  assert.equal(merged.devices.length,1);assert.equal(merged.devices[0].revision,3);assert.equal(merged.totals.readingContactSeconds,current.reading.contactSeconds);
  assert.equal(merged.coverage.complete,false);assert.equal(merged.missingDevices[0].deviceId,other);
  const priorDay = '2026-12-01';
  const earlierSnapshot = {...current, day: priorDay, collectionStartedAt: priorDay+'T01:00:00.000Z', coverageStartAt:priorDay+'T01:00:00.000Z', observedThroughAt:priorDay+'T05:00:00.000Z', vocabulary:null, focusTerms:[], deviceId:other};
  const oldReceipt = {snapshot:earlierSnapshot,receivedAt:priorDay+'T05:00:02.000Z'};
  const otherDay = 'learning-activity/daily/'+priorDay+'/'+other+'.json';
  markers.add(otherDay);
  await original.createJson('learning-activity/prior-evidence/daily/'+priorDay+'/'+other+'.json',oldReceipt);
  const evidence = await migrated.get(priorDay);
  assert.equal(evidence.coverage.earlierObservations,1);
  assert.equal(evidence.devices[0].receivedAt,oldReceipt.receivedAt);
  assert.equal(evidence.coverage.complete,false);
  assert.equal(evidence.totals.readingContactSeconds,earlierSnapshot.reading.contactSeconds);
  markers.delete(otherDay);
  const next={...current,revision:4,reading:{...current.reading,contactSeconds:current.reading.contactSeconds+8}};
  await migrated.put(next);merged=await migrated.get(day);assert.equal(merged.devices[0].revision,4);assert.equal(merged.totals.readingContactSeconds,next.reading.contactSeconds);
  assert.equal((await original.readJson(daily)).value.snapshot.revision,1);
  const previous=await migrated.get('2026-12-01');assert.equal(previous.availability,'no-data');assert.equal(previous.totals,null);
  assert.equal(previous.missingDevices.some(row=>row.deviceId===other),true);assert.equal(markers.size,1);
});
const sync=await compile('apps/reader/src/lib/learningActivitySync.ts',[{name:'isolated-connection',setup(builder){builder.onResolve({filter:/\/(appUpdates|personalSync)$/},args=>({path:args.path,namespace:'qa'}));builder.onLoad({filter:/.*/,namespace:'qa'},args=>({contents:args.path.endsWith('appUpdates')?'export async function getSavedConnection(){return globalThis.__connection??null}':`export const SERVICE_URL='https://fly-view-personal.vercel.app';export const subscribePersonalSyncStatus=()=>()=>{};`,loader:'js'}));}}]);
await test('client connection absence, POST failure and concurrent calls preserve pending evidence',async()=>{
  globalThis.__connection=null;assert.equal((await sync.syncLearningActivity()).status,'not-connected');
  globalThis.__connection={endpoint:'https://fly-view-personal.vercel.app',token};let calls=0;globalThis.fetch=async()=>{calls++;return new Response('',{status:503});};
  await assert.rejects(()=>sync.syncLearningActivity());assert.equal(sync.getLearningActivitySyncStatus().phase,'error');
  globalThis.fetch=async(url,init)=>{calls++;const submitted=JSON.parse(init.body);return Response.json({deviceId:submitted.deviceId,day:submitted.day,acceptedRevision:submitted.revision});};
  const first=sync.syncLearningActivity(),second=sync.syncLearningActivity();assert.equal(first,second);assert.equal((await first).status,'synced');assert.ok(calls>=2);
});
await test('acknowledged activity is replayed only for this device and requested local dates', async () => {
  const sample = await activity.getLocalLearningActivity('2026-12-02');
  assert.ok(sample && sample.revision > 0);
  assert.deepEqual(await activity.listPendingLearningActivity(), []);
  globalThis.__connection = {endpoint: 'https://fly-view-personal.vercel.app', token: token + '-new'};
  const posted = [];
  globalThis.fetch = async (url, init) => {
    if (!init.method) {
      assert.equal(new URL(url).searchParams.get('recoverDevice'), sample.deviceId);
      return Response.json({days: ['2026-12-02','2026-11-24']});
    }
    posted.push(JSON.parse(init.body));
    return Response.json({deviceId: sample.deviceId, day: sample.day, acceptedRevision: sample.revision});
  };
  assert.equal((await sync.syncLearningActivity()).uploaded, 1);
  assert.deepEqual(posted, [sample]);
  assert.equal((await sync.syncLearningActivity()).uploaded, 0);
  assert.deepEqual(await activity.listPendingLearningActivity(), []);
});
console.log(JSON.stringify({ok:true,checks},null,2));
