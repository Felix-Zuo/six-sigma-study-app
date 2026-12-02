import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { serveArchivedPackage, createArchiveProof } from "../server/release-archive.mjs";
import { createDownloadHandler } from "../server/download-handler.mjs";

const directory = await fs.mkdtemp(path.join(os.tmpdir(), "fly-view-archive-qa-"));
try {
  const bytes = randomBytes(11000), key = randomBytes(32).toString("hex"), token = "local-test-private-space-token";
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const parts = ["a.part", "b.part"], split = 4800;
  await fs.writeFile(path.join(directory, parts[0]), bytes.subarray(0,split));
  await fs.writeFile(path.join(directory, parts[1]), bytes.subarray(split));
  const manifest = {sha256, size:bytes.length, version:"test", versionCode:1, notes:[], publishedAt:new Date().toISOString(),
    apkUrl:"https://fly-view-personal.vercel.app/api/download"};
  const archive = (request) => serveArchivedPackage(request, {...manifest, parts}, {directory,key});
  const service = "https://fly-view-release-archive.vercel.app", request = headers => new Request(service + "/api/download", {headers});
  const proof = value => ({"x-fly-release-proof":value});
  assert.equal(archive(request({})).status, 401);
  assert.equal(archive(request({Authorization:"Bearer "+token})).status, 401);
  assert.equal(archive(request(proof(createArchiveProof(key, "0".repeat(64))))).status, 401);
  assert.equal(archive(request(proof(createArchiveProof(key, sha256, Date.now()-125000)))).status, 401);
  assert.equal(archive(request(proof(createArchiveProof("0".repeat(64), sha256)))).status, 401);
  const previous = bytes.subarray(0,split);
  const previousSha = createHash("sha256").update(previous).digest("hex");
  const both = [{ ...manifest, parts }, { sha256:previousSha, size:previous.length, parts:[parts[0]] }];
  for (const [digest, expected] of [[sha256,bytes],[previousSha,previous]]) {
    const served = serveArchivedPackage(request(proof(createArchiveProof(key,digest))),both,{directory,key});
    assert.equal(served.headers.get("x-fly-release-sha256"),digest);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()),expected);
  }
  assert.equal(serveArchivedPackage(request(proof(createArchiveProof(key,"0".repeat(64)))),both,{directory,key}).status,401);
  const env = {FLY_VIEW_SYNC_TOKEN:token, FLY_VIEW_APK_ARCHIVE_ORIGIN:service, FLY_VIEW_APK_ARCHIVE_KEY:key};
  const authorized = new Request(manifest.apkUrl, {headers:{Authorization:"Bearer "+token}});
  let calls = 0;
  const download = createDownloadHandler({env, manifest, getBlob:() => {throw Error("Blob unavailable")}, fetchImpl:(url, init) => {
    ++calls; assert.equal(String(url), service+"/api/download");assert.equal(init.redirect,"error");
    assert.ok(!JSON.stringify(init.headers).includes(token)); return archive(new Request(url,init));
  }});
  assert.equal((await download(new Request(manifest.apkUrl))).status,401);
  assert.equal(calls,0);
  const streamed = await download(authorized);
  assert.equal(streamed.status,200);assert.equal(streamed.headers.get("content-length"),String(bytes.length));
  assert.deepEqual(Buffer.from(await streamed.arrayBuffer()), bytes);
  const bad = createDownloadHandler({env, manifest, fetchImpl:async()=>new Response("wrong"), getBlob:()=>null});
  assert.equal((await bad(authorized)).status,404);
  assert.equal(calls,1);
  console.log("PASS private APK download: anonymous denial, proof expiry and scope, independent credentials, private chunk streaming, wrong archive denied.");
} finally {
  await fs.rm(directory,{recursive:true,force:true});
}
