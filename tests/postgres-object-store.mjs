import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createPersonalObjectStore } from "../server/personal-object-store.mjs";
import { createPersonalRepository } from "../server/personal-repository.mjs";
import { createMaterialsHandler } from "../server/materials-handler.mjs";
import { createLearningActivityRepository } from "../server/learning-activity-store.mjs";
import { materialPollPeriod } from "../server/material-poll-period.mjs";

// Real PostgreSQL in WASM; never read an account or production connection.
// Install @electric-sql/pglite in an isolated directory and pass dist/index.js.
assert.throws(() => createPersonalObjectStore({env: {BLOB_STORE_ID: "old-store"}}),
  err => err.status === 503 && err.code === "storage_unconfigured");
const { PGlite } = await import(process.argv[2] ? pathToFileURL(resolve(process.argv[2])).href : "@electric-sql/pglite");
const db = new PGlite();
const ddl = await readFile(new URL("../server/sql/private-objects.sql", import.meta.url), "utf8");
const env = { FLY_VIEW_DATABASE_URL: "postgresql://synthetic.invalid/unused", FLY_VIEW_SYNC_TOKEN: "isolated-postgres-fixture-credentials" };
const signal = new AbortController().signal;
const count = { queries: 0 };
const sql = { async query(statement, params, options) {
  assert.equal(options.fetchOptions.signal, signal);
  count.queries++;
  return (await db.query(statement, params)).rows;
} };
const store = createPersonalObjectStore({ env, sql, signal });
const repo = createPersonalRepository(store);
const stamp = "2026-12-02T00:00:00.000Z";
const material = (id, revision = 1) => ({ id, title: "Synthetic shelf", category: "general", kind: "article", textEn: "A sample.", textZh: "",
  terms: [], summary: "", createdAt: stamp, updatedAt: stamp, revision, source: "desktop" });
const markers = async path => db.query("INSERT INTO fly_view_private.objects(pathname,value) VALUES ($1, 'null'::jsonb)", [path]);
const unrecovered = err => err?.status === 503 && err.code === "storage_unrecovered";
try {
  await db.exec(ddl);
  const foreign = createPersonalObjectStore({ env:{...env, FLY_VIEW_SYNC_TOKEN:"different-space-secret"}, sql, signal });
  const another = createPersonalObjectStore({ env, sql, signal });
  await db.exec("CREATE ROLE reader_test_anon; SET ROLE reader_test_anon");
  await assert.rejects(db.query("SELECT value FROM fly_view_private.objects"), /permission denied/);
  await db.exec("RESET ROLE");
  // Atomic creation under contention. The loser returns the winner's actual JSON.
  const writes = await Promise.all([store.createJson("test/a", {v:1}), another.createJson("test/a", {v:2})]);
  assert.equal(writes.filter(x=>x.created).length,1);
  assert.deepEqual(writes[0].value,writes[1].value);
  const old = await store.readJson("test/a");
  const edits = await Promise.all([store.replaceJson("test/a",{v:3},old.etag),another.replaceJson("test/a",{v:4},old.etag)]);
  assert.equal(edits.filter(x=>x.replaced).length,1);
  assert.equal((await store.readJson("test/a")).etag,"2");
  assert.equal(await store.readJson("never-created"),null);
  // Simulate losing a successful response, then send the identical commit again.
  await repo.put({material:material("a"),baseRevision:0});
  assert.equal((await repo.put({material:material("a"),baseRevision:0})).idempotent,true);
  const stale = material("a",2);
  await repo.put({material:{...stale,deletedAt:stamp},baseRevision:1});
  await assert.rejects(repo.put({material:stale,baseRevision:1}), e=>e.code==="version_conflict");
  assert.equal((await repo.get("a")).deletedAt,stamp);
  const expectedToken = now => createHash("sha256").update(materialPollPeriod(now)+"personal/a/claims/b0.json\npersonal/a/claims/b1.json\n").digest("hex");
  const morning = Date.parse("2026-12-03T07:30:00+08:00");
  assert.equal(await store.materialChangeToken(morning),expectedToken(morning));
  assert.notEqual(await store.materialChangeToken(morning-1),expectedToken(morning));
  assert.notEqual(await store.materialChangeToken(morning+9*3600_000),expectedToken(morning));

  await markers("personal-heads/b.json");
  await markers("personal/d/claims/b0.json");
  await repo.put({material:material("c"),baseRevision:0});
  await repo.put({material:material("e"),baseRevision:0});
  for(const path of ["personal-heads/b.json","personal/d/claims/b0.json"]){
    await assert.rejects(store.readJson(path),unrecovered);
    await assert.rejects(store.createJson(path,{v:"overwrite"}),unrecovered);
    await assert.rejects(store.replaceJson(path,{v:"overwrite"},"1"),unrecovered);
  }
  await assert.rejects(repo.put({material:material("b"),baseRevision:0}),unrecovered);
  await assert.rejects(repo.put({material:material("d"),baseRevision:0}),unrecovered);
  // New material with a different id remains writable while two heads await recovery.
  await repo.put({material:material("f"),baseRevision:0});
  const route=createMaterialsHandler({env,storeFactory:()=>store,notify:async()=>{}});
  const request = search => new Request("https://example.invalid/api/materials"+search,{headers:{Authorization:"Bearer "+env.FLY_VIEW_SYNC_TOKEN}});
  assert.equal((await route(new Request("https://example.invalid/api/materials"))).status,401);
  assert.equal((await route(request("?id=b"))).status,503);
  assert.equal((await route(request("?id=d"))).status,503);
  let cursor, omitted=0, firstCursor;
  const seen=[];
  do {
    const page=await (await route(request("?limit=1"+(cursor?"&cursor="+encodeURIComponent(cursor):"")))).json();
    assert.ok(Array.isArray(page.materials));seen.push(...page.materials.map(m=>m.id));
    omitted+=page.unavailableCount||0;cursor=page.cursor; if (!firstCursor) firstCursor=cursor;
    assert.equal(page.hasMore,!!cursor);
  } while(cursor);
  assert.deepEqual(seen,["a","c","e","f"]);assert.equal(omitted,2);assert.ok(firstCursor.startsWith("p1."));
  await assert.rejects(foreign.listHeads(firstCursor), e=>e.code==="invalid_page");
  await assert.rejects(store.listHeads("personal-heads/b.json"),e=>e.code==="invalid_page");
  // A verified administrative recovery must wake phones even if paths are identical.
  const before=await store.materialChangeToken(morning);
  await db.query("UPDATE fly_view_private.objects SET value=$1::jsonb,version=version+1 WHERE pathname=$2 AND value='null'::jsonb",
    [JSON.stringify({schemaVersion:1,id:"b",revision:0,digest:null,material:null}),"personal-heads/b.json"]);
  assert.notEqual(await store.materialChangeToken(morning),before);
  const badRoute=createMaterialsHandler({env,storeFactory:()=>({...store,readJson(){throw new Error("provider failure");}})});
  assert.equal((await badRoute(request(""))).status,503);
  // Prefix filtering, page boundaries, exact ordering, and incomplete data propagation.
  await db.exec("INSERT INTO fly_view_private.objects(pathname,value) SELECT 'test_bulk/'||lpad(i::text,4,'0')||'.json', '{}'::jsonb FROM generate_series(1,427) AS i");
  const paths=await store.listPaths("test_bulk/");assert.equal(paths.length,427);assert.equal(paths[426],"test_bulk/0427.json");
  const device = "synthetic-source-device";
  await markers("learning-activity/devices/" + device + ".json");
  const interrupted = await createLearningActivityRepository(store).get("2026-12-02");
  assert.equal(interrupted.totals, null);
  assert.deepEqual(interrupted.missingDevices.map(row => row.deviceId), [device]);
  const day = "2026-12-02/" + device + ".json";
  await markers("learning-activity/daily/" + day);
  assert.deepEqual(await store.missingActivityDays(device), ["2026-12-02"]);
  assert.deepEqual(await store.missingActivityDays("synthetic-other-device"), []);
  await store.createJson("learning-activity/recovery-v1/daily/" + day, { source: "device" });
  assert.deepEqual(await store.missingActivityDays(device), []);
  console.log(JSON.stringify({ok:true,realPostgreSQL:true,externalRequests:0,queries:count.queries}));
} finally {await db.close();}
