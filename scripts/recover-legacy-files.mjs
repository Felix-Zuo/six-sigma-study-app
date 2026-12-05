// Resumes the one-time migration against a read-only copy of the old inventory.
// Run with BLOB_READ_WRITE_TOKEN or pass the token on stdin (--token-stdin).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { get } from '@vercel/blob';

const project = await fs.realpath(fileURLToPath(new URL('../', import.meta.url)));
const inside = (root, child) => child === root || child.startsWith(root + path.sep);
const cleanTag = tag => String(tag).replace(/^W\//, '').replaceAll('"', '');
async function run() {
  const [manifest, directory, option] = process.argv.slice(2);
  if (!manifest || !directory || (option && option !== '--token-stdin')) throw Error('usage');
  const root = await fs.realpath(directory);
  if (inside(project, root)) throw Error('Private output must be outside the repository');
  let token = process.env.BLOB_READ_WRITE_TOKEN;
  if (option === '--token-stdin') {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    token = Buffer.concat(chunks).toString('utf8').trim();
  }
  if (!token || /\s/.test(token)) throw Error('Missing token');
  const {rows} = JSON.parse(await fs.readFile(manifest, 'utf8'));
  const result = {inventory: rows.length, alreadyPresent: 0, recovered: 0, missing: 0, blocked: false};
  for (const row of rows) {
    if (typeof row.path !== 'string' || !row.path.split('/').every(s => /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s)) ||
      !Number.isSafeInteger(row.size) || row.size < 1 || !/^[a-f0-9]{32}$/.test(cleanTag(row.etag))) throw Error('Invalid inventory record');
    const dest = path.join(root, ...row.path.split('/'));
    try {
      const real = await fs.realpath(dest);
      if (!inside(root, real)) throw Error('Unexpected output link');
      const file = await fs.open(real, 'r');
      const digest = createHash('md5');
      try { for await (const bytes of file.createReadStream()) digest.update(bytes); } finally { await file.close(); }
      if (digest.digest('hex') !== cleanTag(row.etag)) throw Error('Existing file failed inventory check');
      result.alreadyPresent++; continue;
    } catch (err) { if (err.code !== 'ENOENT') throw err; }
    if (result.blocked) { result.missing++; continue; }
    let reply;
    try { reply = await get(row.path, {access:'private', token, useCache:false, abortSignal:AbortSignal.timeout(120000)}); }
    catch (err) {
      // A disabled store or denied credential is terminal for this pass.
      if (!/suspend|access|forbidden|not allowed|403|unauthorized/i.test(String(err.name)+' '+String(err.message))) throw err;
      result.blocked = true;
    }
    if (reply?.statusCode === 401 || reply?.statusCode === 403) result.blocked = true;
    if (!reply || reply.statusCode !== 200 || !reply.stream) { result.missing++;continue; }
    if (reply.blob.size !== row.size) throw Error('Remote length mismatch');
    const dir = path.dirname(dest);
    await fs.mkdir(dir, {recursive:true});
    if (!inside(root, await fs.realpath(dir))) throw Error('Unexpected output directory');
    const temp = path.join(dir, '.restore-'+randomUUID());
    const file = await fs.open(temp, 'wx', 0o600);
    try {
      const digest = createHash('md5'); let size=0;
      for await (const raw of reply.stream) {
        const bytes = Buffer.from(raw); size += bytes.length;
        if (size > row.size) throw Error('Object exceeded expected size');
        digest.update(bytes); await file.writeFile(bytes);
      }
      await file.close();
      if (size !== row.size || digest.digest('hex') !== cleanTag(row.etag)) throw Error('Remote object failed inventory check');
      await fs.link(temp,dest);
      result.recovered++;
    } finally { await file.close(); await fs.unlink(temp); }
  }
  console.log(JSON.stringify(result));
  if (result.missing) process.exitCode=2;
}
run().catch(() => { console.error('Legacy recovery failed. No unverified contents were imported.');process.exitCode=1; });
