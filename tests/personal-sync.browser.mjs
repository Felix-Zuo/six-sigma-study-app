import * as library from "/library.js";
import * as sync from "/sync.js";

const nativeFetch = window.fetch;
const results = [];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function test(name, run) { try { await run(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: error instanceof Error ? error.message : String(error) }); } }
const now = "2026-01-01T00:00:00.000Z";
const fakeToken = "test-only-not-a-real-credential";
const connection = { endpoint: sync.SERVICE_URL, token: fakeToken };
const encode = (value) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const code = `flyview://connect#${encode(connection)}`;
const fixture = (id, changes = {}) => ({ id, title: "Original practice", category: "general", kind: "article", textEn: "We check the plan.", textZh: "我们核对计划。", terms: [], summary: "", createdAt: now, updatedAt: now, revision: 1, source: "desktop", ...changes });
const cloud = new Map([["remote-a", fixture("remote-a")], ["remote-b", fixture("remote-b")]]);
let calls = [];
let behavior = "normal";
let waitResolve;
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
window.fetch = async (input, options = {}) => {
  const url = new URL(input);
  assert(url.origin === sync.SERVICE_URL && url.pathname === "/api/materials", "request escaped trusted origin");
  assert(options.credentials === "omit" && options.redirect === "error", "request safety options missing");
  assert(options.headers.Authorization === `Bearer ${fakeToken}`, "authorization missing");
  calls.push({ method: options.method, query: url.search, body: options.body ? JSON.parse(options.body) : undefined });
  if (behavior === "auth") return json({}, 401);
  if (behavior === "wait") await new Promise((resolve, reject) => { waitResolve = resolve; options.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true }); });
  if (behavior === "timeout") return new Promise((_, reject) => { options.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true }); });
  if (options.method === "POST") {
    const payload = JSON.parse(options.body);
    assert(!("baseRevision" in payload.material), "sync metadata leaked into material payload");
    const existing = cloud.get(payload.material.id);
    if ((existing?.revision ?? 0) !== payload.baseRevision) return json({ material: existing }, 409);
    assert(payload.material.revision > payload.baseRevision, "revision did not advance");
    const material = behavior === "enrich" && payload.material.id === "card-sync"
      ? { ...payload.material, terms: payload.material.terms.map((term) => ({ ...term, sourceSentence: payload.material.textEn, contextMeaning: "这里指需要核对的计划", usageTip: "check 后接名词", exampleZh: "我们核对计划。" })) }
      : payload.material;
    cloud.set(material.id, material);
    return json({ material, revision: material.revision, idempotent: false });
  }
  if (behavior === "loop") return json({ materials: [], hasMore: true, cursor: "same" });
  const entries = [...cloud.values()].sort((a, b) => a.id.localeCompare(b.id));
  const offset = Number(url.searchParams.get("cursor") || 0);
  const items = entries.slice(offset, offset + 1);
  const more = offset + 1 < entries.length;
  return json({ materials: items, hasMore: more, ...(more ? { cursor: String(offset + 1) } : {}) });
};

await test("pairing links are parsed without saving credentials or making requests", async () => {
  assert(sync.parsePairingCode(code).endpoint === sync.SERVICE_URL, "link parsing failed");
  assert(sync.parsePairingCode(encode(connection)).token === fakeToken, "plain code parsing failed");
  for (const endpoint of ["https://example.com", `${sync.SERVICE_URL}/extra`, `${sync.SERVICE_URL}?redirect=elsewhere`, `https://user@fly-view-personal.vercel.app`]) {
    let failed = false; try { sync.parsePairingCode(encode({ ...connection, endpoint })); } catch (error) { failed = error.code === "invalid-pairing"; }
    assert(failed, "untrusted pairing endpoint accepted");
  }
  assert(sessionStorage.length === 0 && calls.length === 0, "parsing performed a connection action");
});
await test("unconnected sync has a distinct error and does not pretend success", async () => {
  let failed = false; try { await sync.syncPersonalLibrary(); } catch (error) { failed = error.code === "not-connected"; }
  assert(failed && sync.getPersonalSyncStatus().phase === "not-connected" && calls.length === 0, "unconnected state is ambiguous");
});
await test("connect verifies first, uploads conditional revisions and downloads all pages", async () => {
  const first = await library.savePersonalMaterial(fixture("local"));
  await library.savePersonalMaterial({ ...first, title: "Offline second revision" });
  const result = await sync.connectPersonalLibrary(code);
  assert(calls[0].method === "GET", "credentials were not verified before upload");
  const upload = calls.find((item) => item.method === "POST");
  assert(upload.body.baseRevision === 0 && upload.body.material.revision === 2, "offline jump was not uploaded with its base");
  assert(result.uploaded === 1 && result.downloaded === 2 && result.conflicts.length === 0, "sync counts differ");
  assert((await library.listPersonalMaterials()).length === 3, "paginated materials are missing");
  assert((await library.listPendingMaterials()).length === 0, "upload was not acknowledged");
  assert(!JSON.stringify(await library.exportLearningBackup()).includes(fakeToken), "backup contains connection credentials");
});
await test("concurrent callers share one active sync", async () => {
  behavior = "wait"; calls = [];
  const first = sync.syncPersonalLibrary();
  const second = sync.syncPersonalLibrary();
  assert(first === second, "concurrent sync was not deduplicated");
  for (let i = 0; i < 30 && !waitResolve; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  assert(calls.length === 1, "multiple initial network requests");
  behavior = "normal"; waitResolve(); waitResolve = undefined;
  await first;
});
await test("HTTP conflict retains local edits and preserves the remote version", async () => {
  const local = (await library.listPersonalMaterials()).find((item) => item.id === "local");
  await library.savePersonalMaterial({ ...local, title: "New unsynced local title" });
  cloud.set("local", { ...cloud.get("local"), revision: 3, title: "Remote title" });
  const result = await sync.syncPersonalLibrary();
  assert(result.conflicts.some((item) => item.id === "local" && item.remote.title === "Remote title"), "HTTP conflict not surfaced");
  assert((await library.listPersonalMaterials()).find((item) => item.id === "local").title === "New unsynced local title", "local edit overwritten");
  assert((await library.listPendingMaterials()).some((item) => item.id === "local"), "conflict incorrectly acknowledged");
});
await test("authorization failures preserve connection and unsynced data", async () => {
  behavior = "auth";
  let failed = false; try { await sync.syncPersonalLibrary(); } catch (error) { failed = error.code === "auth"; }
  behavior = "normal";
  assert(failed && sync.getPersonalSyncStatus().phase === "error", "authentication failure not surfaced");
  assert((await library.listPendingMaterials()).some((item) => item.id === "local"), "failed request cleared local edits");
});
await test("request timeout aborts network and reports a retryable failure", async () => {
  const originalTimeout = window.setTimeout;
  window.setTimeout = (callback, delay, ...args) => originalTimeout(callback, delay === 20000 ? 5 : delay, ...args);
  behavior = "timeout";
  let failed = false;
  try { await sync.syncPersonalLibrary(); } catch (error) { failed = error.code === "timeout"; }
  finally { window.setTimeout = originalTimeout; behavior = "normal"; }
  assert(failed, "request timeout was not distinguished");
});
await test("repeated pagination cursors stop safely instead of looping", async () => {
  // Acknowledging the conflict here isolates pagination from the upload phase.
  const pending = await library.listPendingMaterials();
  await library.acknowledgeMaterialsSynced(pending.map(({ id, revision }) => ({ id, revision })));
  behavior = "loop";
  let failed = false; try { await sync.syncPersonalLibrary(); } catch (error) { failed = error.code === "invalid-response"; }
  behavior = "normal";
  assert(failed, "pagination loop not detected");
});
await test("disconnect aborts in-flight work and prevents late cloud data application", async () => {
  behavior = "wait"; calls = [];
  const running = sync.syncPersonalLibrary();
  const observed = running.catch((error) => error);
  for (let i = 0; i < 30 && !waitResolve; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  await sync.disconnectPersonalLibrary();
  const error = await observed;
  behavior = "normal"; waitResolve = undefined;
  assert(error.code === "cancelled" && sync.getPersonalSyncStatus().phase === "not-connected", "disconnect failed to cancel sync");
  assert((await library.listPersonalMaterials()).length === 3, "disconnect deleted local materials");
  assert(!sessionStorage.getItem("fly-view:online-connection:v1"), "connection credentials remain");
});

await test("local saves auto-sync and unresolved conflicts do not create request loops", async () => {
  await sync.connectPersonalLibrary(code);
  const originalTimeout = window.setTimeout;
  const pause = (ms) => new Promise((resolve) => originalTimeout(resolve, ms));
  window.setTimeout = (callback, delay, ...args) => originalTimeout(callback, delay === 1200 ? 10 : delay, ...args);
  const stop = sync.startPersonalLibraryAutoSync();
  try {
    await pause(30);
    await library.savePersonalMaterial(fixture("auto-save"));
    for (let i = 0; i < 100 && !cloud.has("auto-save"); i++) await pause(5);
    assert(cloud.has("auto-save"), "new local material was not automatically uploaded");
    await pause(40);
    const local = (await library.listPersonalMaterials()).find((item) => item.id === "remote-a");
    cloud.set(local.id, { ...cloud.get(local.id), revision: local.revision + 1, title: "Another cloud edit" });
    await library.savePersonalMaterial({ ...local, title: "Conflicting offline local edit" });
    for (let i = 0; i < 100 && !(await library.listMaterialConflicts()).some((item) => item.id === local.id); i++) await pause(5);
    await pause(60);
    const settledCalls = calls.length;
    await pause(80);
    assert(calls.length === settledCalls, "persistent conflict caused repeated automatic sync");
    assert((await library.listPendingMaterials()).some((item) => item.id === local.id), "conflict discarded unsynced local edit");
  } finally { stop(); window.setTimeout = originalTimeout; }
});

await test("server-preserved card fields enrich the upload acknowledgement without a false conflict", async () => {
  const original = await library.savePersonalMaterial(fixture("card-sync", { terms: [{ term: "plan", meaningZh: "计划", exampleEn: "We check the plan." }] }));
  behavior = "enrich";
  let result;
  try { result = await sync.syncPersonalLibrary(); } finally { behavior = "normal"; }
  const stored = (await library.listPersonalMaterials()).find((item) => item.id === original.id);
  assert(stored.terms[0].contextMeaning === "这里指需要核对的计划", "acknowledgement omitted enriched fields");
  assert(!(await library.listPendingMaterials()).some((item) => item.id === original.id), "enriched upload remains dirty");
  assert(!result.conflicts.some((item) => item.id === original.id), "metadata-only acknowledgement created a conflict");
});

await test("one-material pull saves and reads exactly its requested ID without a full sync", async () => {
  const previous = window.fetch;
  let singleCalls = 0;
  window.fetch = async (input, options) => {
    const url = new URL(input); singleCalls++;
    assert(url.origin === sync.SERVICE_URL && url.pathname === '/api/materials' && url.searchParams.get('id') === 'single-daily', 'single pull requested a different endpoint or ID');
    assert(options.method === 'GET' && options.credentials === 'omit' && options.redirect === 'error' && options.cache === 'no-store', 'single pull lost request protections');
    assert(options.headers.Authorization === `Bearer ${fakeToken}`, 'single pull missing bearer');
    return json({ materials: [fixture('single-daily')], hasMore: false });
  };
  try {
    const material = await sync.fetchPersonalMaterialById('single-daily');
    assert(material.id === 'single-daily' && singleCalls === 1, 'single pull waited for or fetched other materials');
    assert((await library.listPersonalMaterials()).some(item => item.id === material.id), 'successful read was not persisted');
    assert(!(await library.listPendingMaterials()).some(item => item.id === material.id), 'remote material was made dirty');
  } finally { window.fetch = previous; }
});
await test("single pull rejects wrong IDs, duplicate records and paginated responses before storage", async () => {
  const previous = window.fetch;
  try {
    for (const payload of [
      { materials: [fixture('wrong-single-id')], hasMore: false },
      { materials: [fixture('single-requested'), fixture('single-requested')], hasMore: false },
      { materials: [fixture('single-requested')], hasMore: true, cursor: 'next' }
    ]) {
      window.fetch = async () => json(payload);
      let error; try { await sync.fetchPersonalMaterialById('single-requested'); } catch (reason) { error = reason; }
      assert(error?.code === 'invalid-response', 'ambiguous single response was accepted');
    }
    assert(!(await library.listPersonalMaterials()).some(item => ['wrong-single-id', 'single-requested'].includes(item.id)), 'rejected single payload was saved');
    window.fetch = async () => { throw new Error('invalid ID made a request'); };
    let error; try { await sync.fetchPersonalMaterialById('../materials'); } catch (reason) { error = reason; }
    assert(error?.code === 'invalid-response', 'invalid ID was not rejected before HTTP');
  } finally { window.fetch = previous; }
});
await test("missing daily material is pending while a tombstone is explicitly deleted", async () => {
  const previous = window.fetch;
  try {
    window.fetch = async () => json({ materials: [], hasMore: false });
    assert(await sync.fetchPersonalMaterialById('not-yet-released') === null, 'empty exact GET was not pending');
    window.fetch = async () => json({ materials: [fixture('single-daily', { revision: 2, deletedAt: now })], hasMore: false });
    let error; try { await sync.fetchPersonalMaterialById('single-daily'); } catch (reason) { error = reason; }
    assert(error?.code === 'deleted', 'deleted report could be confused with a missing report');
    assert(!(await library.listPersonalMaterials()).some(item => item.id === 'single-daily'), 'single pull did not apply tombstone');
  } finally { window.fetch = previous; }
});
await test("single pull is independent of stalled full sync and aborts on disconnect", async () => {
  const previous = window.fetch;
  let releaseList; let exactStarted;
  window.fetch = async (input, options) => {
    if (new URL(input).searchParams.has('id')) {
      exactStarted = true;
      if (new URL(input).searchParams.get('id') === 'independent-single') return json({ materials: [fixture('independent-single')], hasMore: false });
      return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
    }
    return new Promise((resolve, reject) => {
      releaseList = () => resolve(json({ materials: [], hasMore: false }));
      options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    });
  };
  try {
    const full = sync.syncPersonalLibrary().catch(error => error);
    for (let i = 0; i < 100 && !releaseList; i++) await new Promise(resolve => setTimeout(resolve, 1));
    const single = await sync.fetchPersonalMaterialById('independent-single');
    assert(single.id === 'independent-single' && releaseList, 'single ID was blocked by full-library work');
    exactStarted = false;
    const pending = sync.fetchPersonalMaterialById('cancelled-single').catch(error => error);
    for (let i = 0; i < 100 && !exactStarted; i++) await new Promise(resolve => setTimeout(resolve, 1));
    await sync.disconnectPersonalLibrary();
    assert((await pending).code === 'cancelled', 'disconnect did not cancel exact pull');
    await full;
    assert(!(await library.listPersonalMaterials()).some(item => item.id === 'cancelled-single'), 'cancelled material appeared');
  } finally { window.fetch = previous; }
  let error; try { await sync.fetchPersonalMaterialById('after-disconnect'); } catch (reason) { error = reason; }
  assert(error?.code === 'not-connected', 'single pull hid missing pairing');
  await sync.connectPersonalLibrary(code);
});
await test("single request timeout and explicit report generation use guarded contracts", async () => {
  const previous = window.fetch; const originalTimeout = window.setTimeout; const originalNow = Date.now;
  try {
    window.setTimeout = (callback, delay, ...args) => originalTimeout(callback, delay === 20000 ? 5 : delay, ...args);
    window.fetch = async (_, options) => new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
    let error; try { await sync.fetchPersonalMaterialById('timeout-single'); } catch (reason) { error = reason; }
    assert(error?.code === 'timeout', 'single request did not enforce timeout');
    window.setTimeout = originalTimeout;
    let posts = 0;
    Date.now = () => Date.parse('2026-12-02T08:29:00Z');
    window.fetch = async () => { posts++; return json({}); };
    error = undefined; try { await sync.requestDailyLearningReport('2026-12-02'); } catch (reason) { error = reason; }
    assert(error?.code === 'not-due' && posts === 0, 'early report generation made HTTP request');
    Date.now = () => Date.parse('2026-12-02T08:31:00Z');
    window.fetch = async (input, options) => {
      posts++; assert(input === `${sync.SERVICE_URL}/api/daily-report` && options.method === 'POST', 'report endpoint incorrect');
      assert(JSON.parse(options.body).date === '2026-12-02' && options.headers.Authorization === `Bearer ${fakeToken}`, 'report date/auth incorrect');
      return json({ materialId: 'daily-report-2026-12-02', created: true });
    };
    await sync.requestDailyLearningReport('2026-12-02');
    assert(posts === 1, 'explicit report was not one request');
    window.fetch = async () => json({ error: { code: 'material_deleted' } }, 409);
    error = undefined; try { await sync.requestDailyLearningReport('2026-12-02'); } catch (reason) { error = reason; }
    assert(error?.code === 'deleted', 'report tombstone was not respected');
  } finally { window.fetch = previous; window.setTimeout = originalTimeout; Date.now = originalNow; }
});

await test("automatic polling checks a cheap token and imports arbitrary changes without repeated full scans", async () => {
  const previous = window.fetch;
  let token = 'a'.repeat(64), lists = 0, probes = 0;
  let records = [fixture('token-arrival')];
  window.fetch = async (input, options) => {
    if (options.method === 'POST') return json({ material: JSON.parse(options.body).material });
    const url = new URL(input);
    if (url.searchParams.has('changeToken')) { probes++; return json({ token }); }
    lists++; return json({ materials: records, hasMore: false });
  };
  try {
    await sync.syncPersonalLibrary({ checkChanges: true });
    const afterFirst = lists;
    await sync.syncPersonalLibrary({ checkChanges: true });
    assert(lists === afterFirst && probes === 2, 'unchanged token still enumerated library');
    token = 'b'.repeat(64); records = [fixture('token-arrival-two')];
    await sync.syncPersonalLibrary({ checkChanges: true });
    assert(lists === afterFirst + 1 && (await library.listPersonalMaterials()).some(m => m.id === 'token-arrival-two'), 'changed token did not import new nondaily material');
    // A malformed/unsupported change endpoint is bounded by a recent successful pull.
    window.fetch = async input => { if (new URL(input).searchParams.has('changeToken')) return json({ materials: [], hasMore: false }); lists++; return json({ materials: [], hasMore: false }); };
    await sync.syncPersonalLibrary({ checkChanges: true });
    assert(lists === afterFirst + 1, 'legacy token fallback rescanned immediately');
  } finally { window.fetch = previous; }
});
await test("pending report response stays pending and never masquerades as a generated report", async () => {
  const previous = window.fetch; const originalNow = Date.now;
  Date.now = () => Date.parse('2026-12-02T08:31:00Z');
  try {
    window.fetch = async () => json({ materialId: 'daily-report-2026-12-02', created: false, pending: true }, 202);
    assert(await sync.requestDailyLearningReport('2026-12-02') === false, '202 was counted as a report');
    window.fetch = async () => json({ materialId: 'wrong-report', created: false, pending: true }, 202);
    let error; try { await sync.requestDailyLearningReport('2026-12-02'); } catch (e) { error = e; }
    assert(error?.code === 'invalid-response', 'wrong pending ID was accepted');
  } finally { window.fetch = previous; Date.now = originalNow; }
});

window.fetch = nativeFetch;
await nativeFetch("/result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ok: results.every((item) => item.ok), tests: results }) });
