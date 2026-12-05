import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { serveArchivedPackage, createArchiveProof } from "../server/release-archive.mjs";
import { fetchReleaseObject } from "../server/neon-release-object.mjs";
import { publishReleaseObject } from "./publish-private-release.mjs";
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
  const download = createDownloadHandler({env, manifest, fetchImpl:(url, init) => {
    ++calls; assert.equal(String(url), service+"/api/download");assert.equal(init.redirect,"error");
    assert.ok(!JSON.stringify(init.headers).includes(token)); return archive(new Request(url,init));
  }});
  assert.equal((await download(new Request(manifest.apkUrl))).status,401);
  assert.equal(calls,0);
  const streamed = await download(authorized);
  assert.equal(streamed.status,200);assert.equal(streamed.headers.get("content-length"),String(bytes.length));
  assert.deepEqual(Buffer.from(await streamed.arrayBuffer()), bytes);
  const bad = createDownloadHandler({env, manifest, fetchImpl:async()=>new Response("wrong")});
  assert.equal((await bad(authorized)).status,503);
  assert.equal(calls,1);
  assert.equal(streamed.headers.get("X-Fly-Release-Source"),"archive");
  // Neon is always preferred. A missing/mismatched object falls back only to
  // a separately authenticated copy of the same digest.
  const storage={endpoint:"https://br-example.storage.c-1.ap-southeast-1.aws.neon.tech",region:"ap-southeast-1",
    bucket:"release-test",accessKeyId:"example-read-key",secretAccessKey:"synthetic-secret"};
  const neonEnv={...env,FLY_VIEW_APK_NEON_STORAGE:JSON.stringify(storage)};
  let objectCalls=0, fallbackCalls=0;
  let corrupt=false;
  const withNeon=createDownloadHandler({env:neonEnv,manifest,fetchImpl:async (url,init)=>{
    if (url instanceof Request) {
      objectCalls++;assert.equal(url.redirect,"error");
      assert.equal(new URL(url.url).pathname,"/release-test/releases/sha256/"+sha256+".apk");
      const auth=url.headers.get("Authorization");
      assert.ok(auth.startsWith("AWS4-HMAC-SHA256 "));assert.ok(!auth.includes(token));
      return new Response(bytes,{headers:{"Content-Length":String(bytes.length),"x-amz-meta-sha256":corrupt?"wrong":sha256}});
    }
    fallbackCalls++;return archive(new Request(url,init));
  }});
  assert.equal((await withNeon(new Request(manifest.apkUrl))).status,401);assert.equal(objectCalls,0);
  const preferred=await withNeon(authorized);assert.equal(preferred.headers.get("X-Fly-Release-Source"),"neon");
  assert.deepEqual(Buffer.from(await preferred.arrayBuffer()),bytes);assert.equal(fallbackCalls,0);
  corrupt=true;const rescued=await withNeon(authorized);assert.equal(rescued.headers.get("X-Fly-Release-Source"),"archive");
  assert.deepEqual(Buffer.from(await rescued.arrayBuffer()),bytes);assert.equal(fallbackCalls,1);
  for(const wrongHost of ["https://example.com","https://br-example.storage.ap-southeast-1.aws.neon.tech.evil.invalid","https://br-example.storage.eu-west-1.aws.neon.tech"]) {
    const invalid=createDownloadHandler({env:{...env,FLY_VIEW_APK_ARCHIVE_KEY:"",FLY_VIEW_APK_NEON_STORAGE:JSON.stringify({...storage,endpoint:wrongHost})},
      manifest,fetchImpl:()=>{objectCalls++;throw Error("Unexpected outbound request");}});
    assert.equal((await invalid(authorized)).status,503);
  }
  assert.equal(objectCalls,2);
  const payload=randomBytes(4*1024*1024+207), id=createHash("sha256").update(payload).digest("hex");
  const seenRanges=[];let breakLast=true;
  const sendPart=async (req)=>{
    const range=req.headers.get("range");seenRanges.push(range);
    const [,left,right]=range.match(/^bytes=([0-9]+)-([0-9]+)$/);const part=payload.subarray(Number(left),Number(right)+1);
    const partial=Number(left)>0 && breakLast;
    if (partial) breakLast=false;
    return new Response(partial?part.subarray(0,3):part,{status:206,headers:{
      "content-range":"bytes "+left+"-"+right+"/"+payload.length,"content-length":String(part.length),"x-amz-meta-sha256":id}});
  };
  const opened=await fetchReleaseObject(storage,{size:payload.length,sha256:id},new AbortController().signal,sendPart);
  assert.equal(seenRanges.length,1);
  assert.deepEqual(Buffer.from(await new Response(opened.stream).arrayBuffer()),payload);
  assert.equal(seenRanges.length,3);assert.equal(seenRanges[1],seenRanges[2]);
  let stored;
  const putCalls=[];
  const repository=async req=>{
    putCalls.push(req.method);
    if (req.method==="HEAD") return new Response(null,{status:stored?200:404});
    if (req.method==="PUT") {
      assert.equal(req.headers.get("if-none-match"),"*");assert.equal(req.headers.get("x-amz-meta-sha256"),sha256);
      stored=Buffer.from(await req.arrayBuffer());return new Response(null,{status:200});
    }
    return new Response(stored,{headers:{"Content-Length":String(stored.length),"x-amz-meta-sha256":sha256}});
  };
  await publishReleaseObject(storage,bytes,sha256,repository);
  await publishReleaseObject(storage,bytes,sha256,repository);
  assert.deepEqual(putCalls,["HEAD","PUT","GET","HEAD","GET"]);
  stored=Buffer.from(bytes);stored[0]^=255;
  await assert.rejects(publishReleaseObject(storage,bytes,sha256,repository),/did not match/);
  console.log("PASS private APK download: anonymous denial, proof expiry and scope, independent credentials, private chunk streaming, Neon first, authenticated fallback and unsafe hosts denied.");
} finally {
  await fs.rm(directory,{recursive:true,force:true});
}
