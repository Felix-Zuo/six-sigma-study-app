import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { put, get } from '@vercel/blob';
import { releaseInfo } from '../server/release-info.mjs';
const args=process.argv.slice(2);const option=name=>args[args.indexOf(name)+1];
if(!args.includes('--config')||!args.includes('--apk')) throw new Error('Pass --config outside the repository and --apk.');
const configPath=path.resolve(option('--config'));const root=path.resolve('.');
if(configPath.startsWith(root+path.sep)) throw new Error('Credentials must stay outside the repository.');
const cfg=JSON.parse(fs.readFileSync(configPath,'utf8'));const apk=path.resolve(option('--apk'));
const size=fs.statSync(apk).size;const bytes=fs.readFileSync(apk);const sha256=createHash('sha256').update(bytes).digest('hex');
const pathname=releaseInfo.pathname;
const bundled = args.includes('--prepare-server-bundle');
if (!bundled) {
  await put(pathname,bytes,{access:'private',token:cfg.blobToken,addRandomSuffix:false,allowOverwrite:true,contentType:'application/vnd.android.package-archive'});
  const result=await get(pathname,{access:'private',token:cfg.blobToken,useCache:false});
  if(!result||result.statusCode!==200)throw new Error('Private upload verification failed.');
  const digest=createHash('sha256');let received=0;for await(const chunk of result.stream){digest.update(chunk);received+=chunk.length;}
  if(received!==size||digest.digest('hex')!==sha256)throw new Error('Uploaded APK hash mismatch.');
}
const manifest={version:releaseInfo.version,versionCode:releaseInfo.versionCode,notes:releaseInfo.notes,apkUrl:cfg.endpoint+'/api/download',sha256,size,publishedAt:new Date().toISOString()};
fs.writeFileSync('server/release-manifest.mjs','// Verified private APK; public metadata contains no credentials.\nexport const releaseManifest = '+JSON.stringify(manifest,null,2)+';\n');
console.log(JSON.stringify({delivery:bundled?'server-bundle-prepared':'private-blob-verified',size,sha256,manifest:'server/release-manifest.mjs'}));
