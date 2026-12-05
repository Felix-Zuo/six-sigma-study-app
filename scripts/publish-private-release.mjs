import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { releaseInfo } from '../server/release-info.mjs';
import { releaseManifest } from '../server/release-manifest.mjs';
import { createReleaseObjectClient, fetchReleaseObject } from '../server/neon-release-object.mjs';
import { defaultOrigin } from '../server/personal-http.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
async function readPrivate(file) {
  const real = await fs.realpath(file);
  const relative = path.relative(root, real);
  if (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) throw Error('Keep credentials outside the repository.');
  return JSON.parse(await fs.readFile(real, 'utf8'));
}

export async function publishReleaseObject(config, bytes, sha256, fetchImpl = fetch) {
  const send = createReleaseObjectClient(config, fetchImpl);
  const release = {sha256, size:bytes.length};
  const head = await send('HEAD', sha256, {signal:AbortSignal.timeout(20000)});
  if (head.status === 404) {
    const uploaded = await send('PUT', sha256, {body: bytes, signal:AbortSignal.timeout(240000), headers:{
      'Content-Type':'application/vnd.android.package-archive', 'If-None-Match':'*',
      'x-amz-content-sha256':sha256, 'x-amz-meta-sha256':sha256
    }});
    await uploaded.body?.cancel();
    if (!uploaded.ok && uploaded.status !== 412) throw Error('Private release upload failed (' + uploaded.status + ').');
  } else if (head.status !== 200) {
    throw Error('Could not inspect the private release object (' + head.status + ').');
  }
  // Verify the entire upstream object, including the winner of a concurrent PUT.
  // The public release manifest is only updated after this completes.
  const stored = await fetchReleaseObject(config, release, AbortSignal.timeout(15 * 60_000), fetchImpl);
  const digest = createHash('sha256');
  let length = 0;
  for await (const chunk of stored.stream) { length += chunk.length; digest.update(chunk); }
  if (length !== bytes.length || digest.digest('hex') !== sha256) throw Error('Uploaded APK content did not match the signed build.');
}

async function main() {
  const {values:options} = parseArgs({options:{config:{type:'string'},apk:{type:'string'},'storage-config':{type:'string'},'prepare-server-bundle':{type:'boolean'}}});
  if (!options.config || !options.apk) throw Error('Pass --config outside the repository and --apk.');
  const cfg = await readPrivate(options.config);
  assert.equal(cfg.endpoint, defaultOrigin, 'Unexpected public origin');
  const bytes = await fs.readFile(options.apk);
  if (!bytes.length) throw Error('Empty APK.');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (releaseManifest && (releaseInfo.versionCode < releaseManifest.versionCode ||
      (releaseInfo.versionCode === releaseManifest.versionCode && sha256 !== releaseManifest.sha256))) {
    throw Error('Increase the Android version code before publishing different bytes.');
  }
  const bundled = options['prepare-server-bundle'];
  if (!bundled) {
    const file = options['storage-config'] ?? path.join(path.dirname(options.config), 'fly-view-neon-session', 'apk-publisher.private.json');
    await publishReleaseObject(await readPrivate(file), bytes, sha256);
  }
  const release = {version:releaseInfo.version, versionCode:releaseInfo.versionCode, notes:releaseInfo.notes,
    apkUrl:defaultOrigin+'/api/download', sha256,size:bytes.length,
    publishedAt:releaseManifest?.sha256 === sha256 && releaseManifest?.versionCode === releaseInfo.versionCode ? releaseManifest.publishedAt : new Date().toISOString()};
  if (JSON.stringify(release) !== JSON.stringify(releaseManifest)) {
    const target = path.join(root,'server/release-manifest.mjs');
    const temporary = target + '.' + process.pid + '.tmp';
    await fs.writeFile(temporary,'// Verified private APK; public metadata contains no credentials.\nexport const releaseManifest = '+JSON.stringify(release,null,2)+';\n',{flag:'wx'});
    await fs.rename(temporary,target);
  }
  console.log(JSON.stringify({delivery:bundled?'server-bundle-prepared':'neon-private-object-verified',size:release.size,sha256}));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err=>{console.error('Release was not published.', err.message?.replace(/https?:\/\/\S+/g,'[private endpoint]'));process.exitCode=1;});
}
