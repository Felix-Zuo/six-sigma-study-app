import assert from 'node:assert/strict';
import { createDailyReportHandler } from '../server/daily-report-on-demand.mjs';
import { createPersonalRepository } from '../server/personal-repository.mjs';
import { createLearningActivityRepository } from '../server/learning-activity-store.mjs';
import { createLearningActivityHandler } from '../server/learning-activity-handler.mjs';
import { refreshDailyReport } from './daily-learning.mjs';
import { deliverQueued } from '../server/cloud-daily-jobs.mjs';

const token = 'qa-only-daily-report-token-0000';
const env = { FLY_VIEW_DAILY_TASKS: 'enabled', FLY_VIEW_SYNC_TOKEN: token };
const day = '2026-12-02';
const id = `daily-report-${day}`;
const clock = () => new Date('2026-12-02T08:40:00.000Z');
const copy = value => structuredClone(value);
const checks = [];
async function test(name, run) { await run(); checks.push(name); }

function memoryStore() {
  const records = new Map();
  const counters = { reads: 0, creates: 0, replacements: 0, lists: 0 };
  let sequence = 0;
  return {
    records, counters,
    async readJson(path) { counters.reads++; return records.has(path) ? copy(records.get(path)) : null; },
    async createJson(path, value) {
      counters.creates++;
      if (records.has(path)) return { created: false, ...copy(records.get(path)) };
      const record = { value: copy(value), etag: `etag-${++sequence}` };
      records.set(path, record); return { created: true, ...copy(record) };
    },
    async replaceJson(path, value, etag) {
      counters.replacements++;
      if (records.get(path)?.etag !== etag) return { replaced: false };
      const record = { value: copy(value), etag: `etag-${++sequence}` };
      records.set(path, record); return { replaced: true, etag: record.etag };
    },
    async listPaths(prefix) { counters.lists++; return [...records.keys()].filter(path => path.startsWith(prefix)); },
  };
}

function setup({ now = clock, materialStore = memoryStore(), activityStore = memoryStore() } = {}) {
  let factories = 0;
  const handler = createDailyReportHandler({ env, clock: now,
    storeFactory: () => { factories++; return materialStore; },
    activityStoreFactory: () => { factories++; return activityStore; },
  });
  return { handler, materialStore, activityStore, factories: () => factories,
    materials: createPersonalRepository(materialStore), activity: createLearningActivityRepository(activityStore, now) };
}

function request({ method = 'POST', body = { date: day }, auth = `Bearer ${token}`, origin = 'https://localhost' } = {}) {
  return new Request('https://fly-view-personal.vercel.app/api/daily-report', { method,
    headers: { Authorization: auth, Origin: origin, 'Content-Type': 'application/json' },
    ...(['GET', 'OPTIONS'].includes(method) ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}
function snapshot(changes = {}) {
  return {
    schemaVersion: 1, day, timeZone: 'Asia/Shanghai', deviceId: 'qa-device-0000000001', revision: 1,
    collectionStartedAt: '2026-12-01T23:00:00.000Z', coverageStartAt: '2026-12-01T23:00:00.000Z',
    observedThroughAt: '2026-12-02T08:28:00.000Z',
    reading: { contactSeconds: 720, visibleEnglishWordPositions: 384, englishArticleCount: 2, englishChapterCount: 1, method: 'foreground-visible-4s-v1' },
    reviews: { word: { again: 2, fuzzy: 3, remembered: 4 }, phrase: { again: 1, fuzzy: 2, remembered: 3 }, method: 'persisted-fsrs-self-rating-v1' },
    vocabulary: { observedAt: '2026-12-02T08:28:00.000Z', total: 60, words: 40, phrases: 20, dueNow: 7, dueWords: 5, duePhrases: 2, nextDueAt: null },
    focusTerms: [], ...changes,
  };
}
function existingMaterial(deleted = false) {
  const timestamp = clock().toISOString();
  return { id, title: '已有桌面日报', category: 'general', kind: 'memo', textEn: '', textZh: '已审核的统计日报。', terms: [],
    summary: '已有记录', createdAt: timestamp, updatedAt: timestamp, revision: 1, source: 'desktop',
    ...(deleted ? { deletedAt: timestamp } : {}),
  };
}

await test('authentication, CORS and explicit POST precede any storage access', async () => {
  const app = setup();
  assert.equal((await app.handler(request({ auth: '' }))).status, 401);
  assert.equal((await app.handler(request({ auth: 'Bearer invalid-token-000000' }))).status, 401);
  assert.equal((await app.handler(request({ origin: 'https://untrusted.example' }))).status, 403);
  assert.equal((await app.handler(request({ method: 'GET' }))).status, 405);
  const preflight = await app.handler(request({ method: 'OPTIONS', auth: '' }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.equal(app.factories(), 0);
});

await test('Shanghai calendar and 16:30 gate reject early, other days and malformed input', async () => {
  const early = setup({ now: () => new Date('2026-12-02T08:29:59.999Z') });
  let response = await early.handler(request());
  assert.equal(response.status, 409); assert.equal((await response.json()).error.code, 'not_due');
  assert.equal(early.factories(), 0);
  const app = setup();
  for (const date of ['2026-12-01', '2026-12-03']) {
    response = await app.handler(request({ body: { date } }));
    assert.equal(response.status, 409); assert.equal((await response.json()).error.code, 'not_today');
  }
  for (const body of [{ date: '2026-02-29' }, { date: '2026-12-32' }, { date: day, regenerate: true }, {}, [], null]) {
    response = await app.handler(request({ body }));
    assert.equal(response.status, 400); assert.equal((await response.json()).error.code, 'invalid_report_date');
  }
  assert.equal((await app.handler(request({ body: '{' }))).status, 400);
  assert.equal(app.factories(), 0);
  const boundary = setup({ now: () => new Date('2026-12-02T08:30:00.000Z') });
  assert.equal((await boundary.handler(request())).status, 200);
  assert.match((await boundary.materials.get(id)).textZh, /还没有收到今天的设备学习记录/);
  const nextDay = setup({ now: () => new Date('2026-12-02T16:00:00.000Z') });
  response = await nextDay.handler(request());
  assert.equal(response.status, 409); assert.equal((await response.json()).error.code, 'not_today');
});

await test('existing report and deletion win without reading activity or overwriting', async () => {
  for (const deleted of [false, true]) {
    const app = setup();
    const material = existingMaterial(deleted);
    await app.materials.put({ material, baseRevision: 0 });
    const before = app.materialStore.counters.creates;
    const response = await app.handler(request());
    assert.equal(response.status, deleted ? 409 : 200);
    const data = await response.json();
    if (deleted) assert.equal(data.error.code, 'material_deleted');
    else assert.deepEqual(data, { materialId: id, created: false });
    assert.equal(app.activityStore.counters.lists, 0);
    assert.equal(app.materialStore.counters.creates, before);
    assert.deepEqual(await app.materials.get(id), material);
  }
});

await test('real activity summary separates words, phrases, reading and snapshot due counts', async () => {
  const app = setup();
  await app.activity.put(snapshot());
  const response = await app.handler(request());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { materialId: id, created: true });
  assert.match(response.headers.get('cache-control'), /no-store/);
  const report = await app.materials.get(id);
  assert.equal(report.category, 'general'); assert.equal(report.kind, 'memo'); assert.equal(report.revision, 1);
  assert.equal(report.textEn, ''); assert.deepEqual(report.terms, []);
  assert.match(report.textZh, /单词复习：9 次已保存自评（记得 4、模糊 3、忘记 2）/);
  assert.match(report.textZh, /短语复习：6 次已保存自评（记得 3、模糊 2、忘记 1）/);
  assert.match(report.textZh, /阅读接触：720 秒；可见英文词位 384 个/);
  assert.match(report.textZh, /接触的英文个人文章 2 篇、教材章节 1 章/);
  assert.match(report.textZh, /当时到期单词 5 条、短语 2 条/);
  assert.match(report.textZh, /2026-12-02 16:28:00/);
  assert.match(report.textZh, /不是客观答题正确率/);
  assert.match(report.textZh, /零计数不等于当天没有学习/);
  assert.ok(!JSON.stringify(report).includes(token));
  assert.ok(!JSON.stringify(report).includes('qa-device-0000000001'));
});

await test('late-only evidence reports its actual later interval and never backdates to 16:30', async () => {
  const app = setup();
  await app.activity.put(snapshot({ collectionStartedAt: '2026-12-02T08:35:00.000Z', coverageStartAt: '2026-12-02T08:35:00.000Z',
    observedThroughAt: '2026-12-02T08:39:00.000Z', vocabulary: null,
    reading: { contactSeconds: 60, visibleEnglishWordPositions: 100, englishArticleCount: 1, englishChapterCount: 0, method: 'foreground-visible-4s-v1' } }));
  assert.equal((await app.handler(request())).status, 200);
  const report = await app.materials.get(id);
  assert.match(report.textZh, /采集起点 2026-12-02 16:35:00，最后观测 2026-12-02 16:39:00/);
  assert.match(report.textZh, /不冒充截至 16:30 的统计/);
  assert.match(report.textZh, /生成时间：2026-12-02 16:40:00/);
  assert.match(report.textZh, /没有词本快照，到期数量未知/);
});

await test('16:30 stage report distinguishes no data, fresh zero, actual learning and incomplete coverage', async () => {
  const empty = setup();
  const pending = await empty.handler(request());
  assert.equal(pending.status, 200);
  assert.deepEqual(await pending.json(), { materialId: id, created: true });
  const unknown = await empty.materials.get(id);
  assert.match(unknown.textZh, /还没有收到今天的设备学习记录/);
  assert.match(unknown.textZh, /联网后会自动同步/);
  assert.match(unknown.textZh, /没有设备快照可用于确定今日采集区间/);
  assert.match(unknown.textZh, /未启用、未同步、最后观测之后及其他设备的活动均未知/);
  assert.doesNotMatch(unknown.textZh, /阅读和复习都是零/);
  const heartbeat = snapshot({ reading: {contactSeconds:0,visibleEnglishWordPositions:0,englishArticleCount:0,englishChapterCount:0,method:'foreground-visible-4s-v1'}, reviews:{word:{again:0,fuzzy:0,remembered:0},phrase:{again:0,fuzzy:0,remembered:0},method:'persisted-fsrs-self-rating-v1'} });
  await empty.activity.put(heartbeat);
  assert.equal((await empty.handler(request())).status, 200);
  const zero = await empty.materials.get(id);
  assert.equal(zero.revision, 2);
  assert.match(zero.textZh, /这次同步覆盖的记录里，阅读和复习都是零/);
  assert.match(zero.textZh, /零计数不等于当天没有学习/);
  await empty.activity.put(snapshot({revision:2}));
  assert.equal((await empty.handler(request())).status, 200);
  const populated = await empty.materials.get(id);
  assert.equal(populated.revision, 3);
  assert.equal(populated.createdAt, unknown.createdAt);
  assert.match(populated.textZh, /阅读接触：720 秒/);
  const partial = setup();
  await partial.activity.put(snapshot({ observedThroughAt: '2026-12-02T07:00:00.000Z', vocabulary: null }));
  await partial.activityStore.createJson('learning-activity/devices/qa-device-0000000002.json', {
    deviceId: 'qa-device-0000000002', collectionStartedAt: '2026-12-01T00:00:00.000Z', lastObservedAt: '2026-12-01T01:00:00.000Z',
  });
  assert.equal((await partial.handler(request())).status, 200);
  const text = (await partial.materials.get(id)).textZh;
  assert.match(text, /当天没有快照的有 1 台/);
  assert.match(text, /早于查询截止 15 分钟的设备有 1 台，其后活动未知/);
  const uncertainZero = setup();
  await uncertainZero.activity.put({...heartbeat, observedThroughAt:'2026-12-02T07:00:00.000Z',vocabulary:null});
  assert.equal((await uncertainZero.handler(request())).status,200);
  assert.doesNotMatch((await uncertainZero.materials.get(id)).textZh,/阅读和复习都是零/);
});

await test('activity read failure cannot create a false zero-data report or leak errors', async () => {
  const activityStore = memoryStore();
  activityStore.listPaths = async () => { throw new Error(`provider detail ${token}`); };
  const app = setup({ activityStore });
  const response = await app.handler(request());
  assert.equal(response.status, 503); assert.ok(!(await response.text()).includes(token));
  assert.equal(app.materialStore.counters.creates, 0);
  assert.equal(await app.materials.get(id), null);
});

await test('a fresh device heartbeat does not make an old vocabulary snapshot current', async () => {
  const app = setup();
  const value = snapshot();
  value.observedThroughAt = '2026-12-02T08:39:00.000Z';
  value.vocabulary.observedAt = '2026-12-02T07:00:00.000Z';
  await app.activity.put(value);
  assert.equal((await app.handler(request())).status, 200);
  const text = (await app.materials.get(id)).textZh;
  assert.match(text, /新的设备心跳不代表词本已刷新，当前到期数仍未知/);
  assert.match(text, /早于查询截止 15 分钟的设备有 0 台/);
});

await test('two simultaneous mobile requests create one immutable initial report', async () => {
  const app = setup();
  await app.activity.put(snapshot());
  const responses = await Promise.all([app.handler(request()), app.handler(request())]);
  assert.ok(responses.every(response => response.status === 200));
  const values = await Promise.all(responses.map(response => response.json()));
  assert.equal(values.filter(value => value.created).length, 1);
  assert.equal([...app.materialStore.records.keys()].filter(path => path.includes('/claims/')).length, 1);
  assert.equal((await app.materials.get(id)).revision, 1);
});

await test('a racing desktop writer or deletion wins the initial CAS without replacement', async () => {
  for (const deleted of [false, true]) {
    const app = setup();
    await app.activity.put(snapshot());
    const desktop = existingMaterial(deleted);
    const originalCreate = app.materialStore.createJson.bind(app.materialStore);
    let raced = false;
    app.materialStore.createJson = async (path, value) => {
      if (!raced && path.endsWith('/claims/b0.json')) {
        raced = true;
        await app.materials.put({ material: desktop, baseRevision: 0 });
      }
      return originalCreate(path, value);
    };
    const response = await app.handler(request());
    assert.equal(response.status, deleted ? 409 : 200);
    const data = await response.json();
    assert.equal(deleted ? data.error.code : data.created, deleted ? 'material_deleted' : false);
    assert.deepEqual(await app.materials.get(id), desktop);
  }
});

await test('an interrupted write is recovered by readback instead of regenerating a competing revision', async () => {
  const app = setup();
  await app.activity.put(snapshot());
  const originalCreate = app.materialStore.createJson.bind(app.materialStore);
  let failed = false;
  app.materialStore.createJson = async (path, value) => {
    if (!failed && path.endsWith('/r1.json')) { failed = true; throw new Error('simulated lost write response'); }
    return originalCreate(path, value);
  };
  const response = await app.handler(request());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).created, false);
  assert.equal((await app.materials.get(id)).revision, 1);
  assert.equal([...app.materialStore.records.keys()].filter(path => path.includes('/claims/')).length, 1);
});

const activityRequest = body => new Request('https://fly-view-personal.vercel.app/api/learning-activity', {
  method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body),
});
function activityHandler(app, options = {}) {
  return createLearningActivityHandler({env,clock,storeFactory:()=>app.activityStore,
    materialStoreFactory:()=>app.materialStore,notify:async()=>({sent:0,failed:0}),...options});
}

await test('cancellation keeps activity sync and stops report creation from legacy clients',async()=>{
  const app=setup();
  const off={FLY_VIEW_SYNC_TOKEN:token};
  const disabled=createDailyReportHandler({env:off,clock,storeFactory:()=>assert.fail('report storage opened')});
  assert.equal((await disabled(request({auth:''}))).status,401);
  const response=await disabled(request());
  assert.equal(response.status,202);
  assert.deepEqual(await response.json(),{materialId:id,created:false,pending:true,disabled:true});
  let refreshes=0;
  const post=activityHandler(app,{env:off,refreshReport:async()=>{refreshes++;}});
  assert.equal((await post(activityRequest(snapshot()))).status,200);
  assert.ok(app.activityStore.records.size>0);
  assert.equal(refreshes,0);
  assert.equal(app.materialStore.records.size,0);
});

await test('authenticated late activity automatically fills the existing stage report without a manual receive action', async () => {
  const app=setup();
  await app.handler(request());
  const before=await app.materials.get(id);
  const post=activityHandler(app);
  const late=snapshot({observedThroughAt:'2026-12-02T08:39:00.000Z'});
  const accepted=await post(activityRequest(late));
  assert.equal(accepted.status,200);
  assert.equal((await accepted.json()).acceptedRevision,1);
  const after=await app.materials.get(id);
  assert.equal(after.revision,2);assert.equal(after.createdAt,before.createdAt);
  assert.match(after.textZh,/阅读接触：720 秒/);
  assert.match(after.textZh,/最后观测 2026-12-02 16:39:00/);
  assert.match(after.textZh,/不冒充截至 16:30/);
  assert.equal((await post(activityRequest(late))).status,200);
  assert.equal((await app.materials.get(id)).revision,2);
  // A fresh heartbeat with no new counters or coverage quality is not new learning.
  assert.equal((await post(activityRequest({...late,revision:2,observedThroughAt:'2026-12-02T08:40:00.000Z'}))).status,200);
  assert.equal((await app.materials.get(id)).revision,2);
});

await test('manual edits and tombstones permanently leave automatic report ownership, including copied summary labels', async () => {
  for(const deleted of [false,true]){
    const app=setup();await app.handler(request());
    const automatic=await app.materials.get(id);
    const manual={...automatic,revision:2,textZh:deleted?automatic.textZh:'我的补充：今天已经练过口语。',
      ...(deleted?{deletedAt:clock().toISOString()}:{})};
    await app.materials.put({material:manual,baseRevision:1});
    assert.equal((await activityHandler(app)(activityRequest(snapshot()))).status,200);
    assert.deepEqual(await app.materials.get(id),manual);
    assert.equal((await app.handler(request())).status,deleted?409:200);
    assert.deepEqual(await app.materials.get(id),manual);
  }
});

await test('a user edit racing a late automatic refresh wins without a further overwrite', async () => {
  const app=setup();await app.handler(request());
  const initial=await app.materials.get(id),manual={...initial,revision:2,textZh:'手动保留的日报说明。'};
  const create=app.materialStore.createJson.bind(app.materialStore);let raced=false;
  app.materialStore.createJson=async(path,value)=>{
    if(!raced&&path.endsWith('/claims/b1.json')){raced=true;await app.materials.put({material:manual,baseRevision:1});}
    return create(path,value);
  };
  await app.activity.put(snapshot());
  assert.equal((await app.handler(request())).status,200);
  assert.deepEqual(await app.materials.get(id),manual);
});

await test('concurrent devices are eventually represented by one CAS chain, with no counter rollback', async () => {
  const app=setup();await app.handler(request());
  const first=snapshot(),second=snapshot({deviceId:'qa-device-0000000002'});
  const post=activityHandler(app);
  const responses=await Promise.all([post(activityRequest(first)),post(activityRequest(second))]);
  assert.ok(responses.every(response=>response.status===200));
  const report=await app.materials.get(id);
  assert.match(report.textZh,/阅读接触：1440 秒/);
  assert.match(report.textZh,/已同步设备 2 台/);
  const revision=report.revision;
  await post(activityRequest(first));
  assert.equal((await app.materials.get(id)).revision,revision);
});

await test('lost initial acknowledgement preserves private provenance so later data can still fill the report', async () => {
  const app=setup();const create=app.materialStore.createJson.bind(app.materialStore);let failed=false;
  app.materialStore.createJson=async(path,value)=>{
    if(!failed&&path.endsWith('/r1.json')){failed=true;throw Error('response lost');}
    return create(path,value);
  };
  assert.equal((await app.handler(request())).status,200);
  await activityHandler(app)(activityRequest(snapshot()));
  assert.equal((await app.materials.get(id)).revision,2);
  assert.match((await app.materials.get(id)).textZh,/阅读接触：720 秒/);
});

await test('a report refresh failure never rejects already saved statistics, and an idempotent retry repairs it', async () => {
  const app=setup();await app.handler(request());
  const failing=activityHandler(app,{refreshReport:async()=>{throw Error('unavailable');}});
  assert.equal((await failing(activityRequest(snapshot()))).status,200);
  assert.equal((await app.activity.get(day)).totals.readingContactSeconds,720);
  assert.equal((await app.materials.get(id)).revision,1);
  assert.equal((await activityHandler(app)(activityRequest(snapshot()))).status,200);
  assert.equal((await app.materials.get(id)).revision,2);
});

await test('activity GET, pre-slot uploads and historical uploads never create or rewrite a report', async () => {
  const app=setup();let refreshes=0;
  const refreshReport=async()=>{refreshes++;throw Error('must not refresh');};
  const early=activityHandler(app,{clock:()=>new Date('2026-12-02T08:29:00.000Z'),refreshReport});
  assert.equal((await early(activityRequest(snapshot()))).status,200);
  const later=activityHandler(app,{clock:()=>new Date('2026-12-03T09:00:00.000Z'),refreshReport});
  assert.equal((await later(activityRequest(snapshot()))).status,200);
  assert.equal((await later(new Request(`https://fly-view-personal.vercel.app/api/learning-activity?date=${day}`,{headers:{Authorization:`Bearer ${token}`}}))).status,200);
  assert.equal(refreshes,0);assert.equal(await app.materials.get(id),null);
});

await test('desktop backup refresh shares the cloud report and cannot replace a manual draft or deleted report', async () => {
  const app=setup(),config={endpoint:'https://fly-view-personal.vercel.app',token};
  const bridge=async(url,init)=>{
    assert.equal(url,'https://fly-view-personal.vercel.app/api/daily-report');
    assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
    assert.deepEqual(JSON.parse(init.body),{date:day});
    return app.handler(new Request(url,init));
  };
  assert.equal((await refreshDailyReport(config,day,bridge)).created,true);
  assert.equal((await refreshDailyReport(config,day,bridge)).created,false);
  assert.equal((await app.materials.get(id)).revision,1);
  const original=await app.materials.get(id),manual={...original,revision:2,textZh:'经过本人确认的说明。'};
  await app.materials.put({material:manual,baseRevision:1});
  await refreshDailyReport(config,day,bridge);
  assert.deepEqual(await app.materials.get(id),manual);
  await app.materials.put({material:{...manual,revision:3,deletedAt:clock().toISOString()},baseRevision:2});
  await assert.rejects(()=>refreshDailyReport(config,day,bridge),/HTTP 409/);
});

await test('the real queued 16:30 delivery can send a stage report before any device heartbeat arrives', async () => {
  const app=setup({now:()=>new Date('2026-12-02T08:30:00.000Z')});
  const notified=[];
  await deliverQueued({kind:'report',date:day},{env,clock:()=>new Date('2026-12-02T08:30:00.000Z'),
    storeFactory:()=>app.materialStore,report:app.handler,notify:async material=>{notified.push(material);return {sent:1,failed:0};}});
  assert.equal(notified.length,1);
  assert.equal(notified[0].id,id);assert.equal(notified[0].revision,1);
  assert.match(notified[0].textZh,/还没有收到今天的设备学习记录/);
  assert.doesNotMatch(notified[0].textZh,/阅读和复习都是零/);
});

await test('day seven compares actual daily snapshots, retains unknown days and updates when earlier evidence arrives', async () => {
  const end = '2026-12-08', reportId = 'daily-report-' + end;
  const app = setup({now: () => new Date(end+'T08:30:00.000Z')});
  const source = snapshot();
  const evidence = {term:'come in handy',kind:'phrase',state:'again',evidence:'fsrs-self-rating',
    observedAt:source.observedThroughAt,dueAt:source.observedThroughAt};
  await app.activity.put({...source,focusTerms:[evidence]});
  const get = () => app.handler(request({body:{date:end}}));
  assert.equal((await get()).status,200);
  const first = await app.materials.get(reportId);
  assert.match(first.textZh,/本周有 1 天取得设备快照/);
  assert.match(first.textZh,/2026-12-02　阅读接触 384 个词位/);
  assert.match(first.textZh,/2026-12-03　没有同步快照，学习量未知/);
  assert.doesNotMatch(first.textZh,/2026-12-03　阅读接触 0/);
  assert.equal((await (await get()).json()).created,false);
  const earlier=structuredClone(source);earlier.day='2026-12-03';
  earlier.coverageStartAt='2026-12-03T07:00:00.000Z';earlier.observedThroughAt='2026-12-03T08:28:00.000Z';
  earlier.vocabulary=null;earlier.focusTerms=[];
  await app.activity.put(earlier);
  assert.equal((await get()).status,200);
  const revised=await app.materials.get(reportId);
  assert.equal(revised.revision,first.revision+1);assert.match(revised.textZh,/本周有 2 天取得设备快照/);
});

console.log(JSON.stringify({ ok: true, checks }, null, 2));
