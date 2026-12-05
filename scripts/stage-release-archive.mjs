import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { releaseManifest } from "../server/release-manifest.mjs";

// Source for a private-source Vercel project with just one authenticated API.
// Chunking makes each upload retryable. No part is inside the public directory.
const apk = process.argv[2];
assert.ok(apk, "Pass the signed APK or --synthetic for a transport check.");
const extra = process.argv.slice(3);
assert.ok(extra.length === 0 || (extra.length === 3 && extra[0] === "--previous-apk" && /^[a-f0-9]{64}$/.test(extra[2])),
  "Use --previous-apk <signed-package> <verified-sha256> to keep the previous release available.");
const fixture = apk === "--synthetic";
const bytes = fixture ? Buffer.from("FLY view private archive transport fixture\n".repeat(47000)) : await fs.readFile(apk);
const sha = data => createHash("sha256").update(data).digest("hex");
const sha256 = sha(bytes);
if (!fixture) {
  assert.equal(sha256, releaseManifest.sha256, "APK does not match release manifest.");
  assert.equal(bytes.length, releaseManifest.size, "APK has wrong length.");
}
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "fly-view-release-archive-"));
const privateDir = path.join(directory, "server", "private-release");
await fs.mkdir(privateDir, {recursive:true});
await fs.mkdir(path.join(directory, "public"));
await fs.mkdir(path.join(directory, "api"));
await fs.copyFile(new URL("../server/release-archive.mjs", import.meta.url), path.join(directory, "server", "release-archive.mjs"));
const archived = new Set();
async function stagePackage(data) {
  const parts = [];
  for (let offset = 0; offset < data.length; offset += 768 * 1024) {
    const part = data.subarray(offset, offset + 768 * 1024);
    const name = sha(part) + ".part";
    if (!archived.has(name)) {
      await fs.writeFile(path.join(privateDir, name), part, {mode:0o600,flag:"wx"});
      archived.add(name);
    }
    parts.push(name);
  }
  return { sha256:sha(data), size:data.length, parts };
}
const manifests = [await stagePackage(bytes)];
if (extra.length) {
  const previous = await fs.readFile(extra[1]);
  assert.equal(sha(previous), extra[2], "Previous APK does not match its published digest.");
  assert.notEqual(extra[2], sha256, "The previous APK must be a different release.");
  manifests.push(await stagePackage(previous));
}
await fs.writeFile(path.join(directory,"server","archive-manifest.mjs"), "export default " + JSON.stringify(manifests) + ";\n");
await fs.writeFile(path.join(directory,"api","download.mjs"),
  'import manifest from "../server/archive-manifest.mjs";\nimport {serveArchivedPackage} from "../server/release-archive.mjs";\nexport default { fetch: request => serveArchivedPackage(request, manifest) };\n');
await fs.writeFile(path.join(directory,"public","index.html"), '<!doctype html><title>FLY view</title>');
await fs.writeFile(path.join(directory,"package.json"), JSON.stringify({name:"fly-view-private-release-archive",private:true,type:"module"}));
await fs.writeFile(path.join(directory,"vercel.json"), JSON.stringify({
  framework:null, outputDirectory:"public",buildCommand:"node --version",installCommand:"node --version",regions:["sin1"],
  functions:{"api/download.mjs":{maxDuration:300,includeFiles:"server/private-release/*.part"}}
}));
console.log(JSON.stringify({directory,sha256,size:bytes.length,parts:manifests[0].parts.length,versions:manifests.length,uniqueParts:archived.size,synthetic:fixture}));
