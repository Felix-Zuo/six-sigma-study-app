import assert from 'node:assert/strict';
import { createDailyReportHandler } from '../server/daily-report-on-demand.mjs';
import { createPersonalRepository } from '../server/personal-repository.mjs';
import { createLearningActivityRepository } from '../server/learning-activity-store.mjs';

const token = 'qa-only-daily-report-token-0000';
const env = { FLY_VIEW_SYNC_TOKEN: token };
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
  assert.equal((await boundary.handler(request())).status, 202);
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

await test('no data stays unknown; stale and missing devices remain visible', async () => {
  const empty = setup();
  const pending = await empty.handler(request());
  assert.equal(pending.status, 202);
  assert.deepEqual(await pending.json(), { materialId: id, created: false, pending: true });
  assert.equal(await empty.materials.get(id), null);
  assert.equal(empty.materialStore.counters.creates, 0);
  const heartbeat = snapshot({ reading: {contactSeconds:0,visibleEnglishWordPositions:0,englishArticleCount:0,englishChapterCount:0,method:'foreground-visible-4s-v1'}, reviews:{word:{again:0,fuzzy:0,remembered:0},phrase:{again:0,fuzzy:0,remembered:0},method:'persisted-fsrs-self-rating-v1'} });
  await empty.activity.put(heartbeat);
  assert.equal((await empty.handler(request())).status, 202);
  assert.equal(await empty.materials.get(id), null);
  await empty.activity.put(snapshot({revision:2}));
  assert.equal((await empty.handler(request())).status, 200);
  const partial = setup();
  await partial.activity.put(snapshot({ observedThroughAt: '2026-12-02T07:00:00.000Z', vocabulary: null }));
  await partial.activityStore.createJson('learning-activity/devices/qa-device-0000000002.json', {
    deviceId: 'qa-device-0000000002', collectionStartedAt: '2026-12-01T00:00:00.000Z', lastObservedAt: '2026-12-01T01:00:00.000Z',
  });
  assert.equal((await partial.handler(request())).status, 200);
  const text = (await partial.materials.get(id)).textZh;
  assert.match(text, /当天没有快照的有 1 台/);
  assert.match(text, /早于查询截止 15 分钟的设备有 1 台，其后活动未知/);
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

console.log(JSON.stringify({ ok: true, checks }, null, 2));
