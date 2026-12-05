// The app's private PostgreSQL object table, including history and recovery markers.
// Use --help for backup, verification and disaster recovery. No credentials or
// article content are printed. The source connection is only used for SELECT.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { neon } from '@neondatabase/serverless';
import { createPersonalRepository } from '../server/personal-repository.mjs';
import { createPostgresObjectStore } from '../server/postgres-object-store.mjs';

const help = `FLY view private PostgreSQL backup (Node 22+)
  backup --connection <private JSON with url> --archives <private dir> --key <key file> [--inventory <legacy inventory.json>]
  verify --archive <.flybak> --key <key file> [--engine <PGlite dist/index.js>] [--min-legacy N] [--min-materials N]
  restore-sql --archive <.flybak> --key <key file> --output <new private .sql file>

backup creates a random 32-byte key on first use. Keep a separate secure copy:
the archive cannot be recovered without it. Private directories must exist
outside this repository. Archives and SQL files are never overwritten.
verify restores into fresh, memory-only PostgreSQL (install @electric-sql/pglite
or specify --engine). Thresholds distinguish unresolved old objects from actual
readable articles. For recovery, restore-sql writes an unencrypted psql script;
import it with psql -X --set ON_ERROR_STOP=on --file <file> into a NEW database.
Its transaction refuses an existing fly_view_private schema.`;
const root = await fs.realpath(fileURLToPath(new URL('../', import.meta.url)));
const ddl = await fs.readFile(new URL('../server/sql/private-objects.sql', import.meta.url), 'utf8');
const magic = Buffer.from('FLYVIEW-PG-BACKUP-1\n');
const zip = promisify(gzip), unzip = promisify(gunzip);
const sha = input => createHash('sha256').update(input).digest('hex');
class BackupError extends Error {}
const ensure = (ok, message) => { if (!ok) throw new BackupError(message); };

async function privatePath(input, directory = false) {
  ensure(typeof input === 'string' && input, 'A required private file or directory was not supplied.');
  const full = path.resolve(input);
  const parent = await fs.realpath(directory ? full : path.dirname(full));
  // Check existing files as well as their parents to reject links into the repository.
  let target = directory ? parent : path.join(parent, path.basename(full));
  if (!directory) {
    try {
      const existing = await fs.lstat(target);
      ensure(existing.isFile() && !existing.isSymbolicLink(), 'Private input must be a regular file.');
      target = await fs.realpath(target);
    } catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
  const rel = path.relative(root, target);
  ensure(path.isAbsolute(rel) || rel.startsWith('..' + path.sep), 'Store private files outside this repository.');
  return target;
}

async function saveNew(target, data) {
  const tmp = target + '.' + randomBytes(8).toString('hex') + '.part';
  const file = await fs.open(tmp, 'wx', 0o600);
  try {
    try { await file.writeFile(data); await file.sync(); } finally { await file.close(); }
    await fs.link(tmp, target); // Atomic publish without replacing another writer.
  } finally { await fs.unlink(tmp); }
}

async function readKey(input, create = false) {
  const file = await privatePath(input);
  if (create) {
    try { await fs.access(file); } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      try { await saveNew(file, randomBytes(32)); } catch (race) { if (race.code !== 'EEXIST') throw race; }
    }
  }
  const key = await fs.readFile(file);
  ensure(key.length === 32, 'The backup key must have exactly 32 bytes.');
  return key;
}

async function encrypt(archive, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(magic);
  const payload = await zip(Buffer.from(JSON.stringify(archive)));
  const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
  return Buffer.concat([magic, iv, cipher.getAuthTag(), ciphertext]);
}

async function openArchive(input, key) {
  const raw = await fs.readFile(await privatePath(input)), offset = magic.length;
  ensure(raw.length > offset + 28 && raw.subarray(0,offset).equals(magic), 'Unrecognized archive format.');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(offset,offset + 12));
  decipher.setAAD(magic);
  decipher.setAuthTag(raw.subarray(offset + 12,offset + 28));
  let plain;
  try { plain = Buffer.concat([decipher.update(raw.subarray(offset + 28)), decipher.final()]); }
  catch { throw new BackupError('Archive authentication failed. Check the key and archive integrity.'); }
  const data = JSON.parse((await unzip(plain)).toString('utf8'));
  ensure(data.format === 1 && Array.isArray(data.rows) && Array.isArray(data.legacy), 'Invalid archive manifest.');
  ensure(new Set(data.rows.map(r => r.pathname)).size === data.rows.length, 'Archive contains duplicate paths.');
  for (const row of data.rows) {
    ensure(typeof row.pathname === 'string' && /^[1-9]\d{0,18}$/.test(row.version) && sha(row.body) === row.digest, 'Archive row digest or version is invalid.');
  }
  return data;
}

function batches(entries) {
  const result = []; let batch = [], bytes = 0;
  for (const entry of entries) {
    if (batch.length >= 160 || (batch.length && bytes + entry.bytes > 800_000)) {
      result.push(batch); batch = []; bytes = 0;
    }
    batch.push(entry); bytes += entry.bytes;
  }
  if (batch.length) result.push(batch);
  return result;
}

// One MVCC snapshot freezes path, content hash, and version together. Batches
// only accept bodies matching that snapshot, even if other writers run later.
async function capture(sql) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const startedAt = new Date().toISOString();
    const manifest = await sql`SELECT pathname, version::text, octet_length(value::text) AS bytes,
      to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS captured_at,
      encode(sha256(convert_to(value::text, 'UTF8')), 'hex') AS digest
      FROM fly_view_private.objects ORDER BY pathname`;
    const rows = []; let changed = false;
    for (const batch of batches(manifest)) {
      const payload = JSON.stringify(batch.map(r => r.pathname));
      const values = await sql`SELECT pathname, version::text, value::text AS body FROM fly_view_private.objects
        WHERE pathname IN (SELECT jsonb_array_elements_text(${payload}::jsonb)) ORDER BY pathname`;
      if (values.length !== batch.length || values.some((row,i) => row.pathname !== batch[i].pathname
        || row.version !== batch[i].version || sha(row.body) !== batch[i].digest)) { changed = true; break; }
      rows.push(...values.map((row,i) => ({...row, digest:batch[i].digest})));
    }
    if (!changed) return {capturedAt:manifest[0]?.captured_at ?? startedAt, rows};
  }
  throw new BackupError('The database changed repeatedly during capture. Run backup again.');
}

async function oldPaths(input) {
  if (!input) return [];
  const data = JSON.parse(await fs.readFile(await privatePath(input), 'utf8'));
  ensure(Array.isArray(data.rows), 'Legacy inventory is missing its object list.');
  const paths = data.rows.map(r => r.path).filter(p => p.endsWith('.json'));
  ensure(paths.length && new Set(paths).size === paths.length, 'Invalid legacy inventory.');
  return paths;
}

function coverage(data) {
  const byPath = new Map(data.rows.map(r => [r.pathname,r]));
  ensure(data.legacy.every(name => byPath.has(name)), 'At least one legacy inventory path is absent from this snapshot.');
  const legacyUnknown = data.legacy.filter(name => byPath.get(name).body === 'null').length;
  return {objects:byPath.size, recoveryMarkers:data.rows.filter(r => r.body === 'null').length,
    legacyCovered:data.legacy.length, legacyReadable:data.legacy.length - legacyUnknown, legacyRecoveryMarkers:legacyUnknown};
}

async function verify(data, options) {
  const module = options.engine ? pathToFileURL(path.resolve(options.engine)).href : '@electric-sql/pglite';
  const {PGlite} = await import(module);
  const db = new PGlite(); // Always empty, only in memory; no network endpoint.
  try {
    await db.exec('CREATE SCHEMA fly_view_private;\n' + ddl);
    // Use PostgreSQL's COPY parser and exactly the same text rows as the
    // portable psql export. /dev/blob is PGlite's in-memory file device.
    await db.exec("COPY fly_view_private.objects(pathname,value,version) FROM '/dev/blob';",
      {blob:new Blob([copyRows(data)])});
    ensure((await db.query('SELECT count(*)::int AS n FROM fly_view_private.objects')).rows[0].n === data.rows.length, 'Restore row count mismatch.');
    for (const row of data.rows) {
      const [restored] = (await db.query('SELECT version::text, value::text AS body FROM fly_view_private.objects WHERE pathname=$1',[row.pathname])).rows;
      ensure(restored && restored.version === row.version && sha(restored.body) === row.digest, 'Restored JSON or conditional-write version differs.');
    }
    const store = createPostgresObjectStore({env:{FLY_VIEW_SYNC_TOKEN:randomBytes(32).toString('hex')},
      sql:{query:async (statement, params) => (await db.query(statement,params)).rows}});
    const repository = createPersonalRepository(store);
    const result = {...coverage(data), currentMaterials:0, removedMaterials:0, unavailableHeads:0, emptyHeads:0};
    for (const row of data.rows.filter(r => r.pathname.startsWith('personal-heads/'))) {
      const id = /^personal-heads\/([A-Za-z0-9][A-Za-z0-9._-]{0,179})\.json$/.exec(row.pathname)?.[1];
      ensure(id, 'Invalid material index path.');
      try {
        const material = await repository.get(id);
        if (!material) result.emptyHeads++;
        else if (material.deletedAt) result.removedMaterials++;
        else result.currentMaterials++;
      } catch (err) { if (err.code !== 'storage_unrecovered') throw err; result.unavailableHeads++; }
    }
    for (const [option, actual] of [['min-legacy',result.legacyCovered],['min-materials',result.currentMaterials]]) {
      if (options[option] !== undefined) ensure(/^\d+$/.test(options[option]) && actual >= Number(options[option]), 'Restored records are below the requested minimum.');
    }
    return result;
  } finally { await db.close(); }
}

// COPY text format escapes the path and JSON separately. This keeps data out of
// SQL syntax and round-trips JSON numerics without a JavaScript Number cast.
const copyText = value => value.replaceAll('\\','\\\\').replaceAll('\t','\\t').replaceAll('\n','\\n').replaceAll('\r','\\r');
function copyRows(data) {
  return data.rows.map(row => [row.pathname,row.body,row.version].map(copyText).join('\t') + '\n').join('');
}
function sqlDump(data) {
  const lines = ['\\set ON_ERROR_STOP on','\\encoding UTF8','BEGIN;', 'CREATE SCHEMA fly_view_private;', ddl,
    'COPY fly_view_private.objects(pathname,value,version) FROM stdin;'];
  return lines.join('\n') + '\n' + copyRows(data) + '\\.\nCOMMIT;\n';
}

async function main() {
  const {values,positionals} = parseArgs({allowPositionals:true,options:Object.fromEntries(
    ['connection','archives','key','inventory','archive','engine','min-legacy','min-materials','output'].map(name => [name,{type:'string'}]).concat([['help',{type:'boolean'}]]))});
  if (values.help) { console.log(help); return; }
  const [mode] = positionals;
  ensure(positionals.length === 1 && ['backup','verify','restore-sql'].includes(mode), 'Use --help to choose a backup or restore command.');
  if (mode === 'backup') {
    const connection = JSON.parse(await fs.readFile(await privatePath(values.connection), 'utf8'));
    const dir = await privatePath(values.archives, true);
    ensure(dir !== path.dirname(await privatePath(values.key)), 'Keep the encryption key and archives in separate private directories.');
    const legacy = await oldPaths(values.inventory);
    const data = {format:1, legacy, ...await capture(neon(connection.url))};
    const counts = coverage(data);
    const filename = 'fly-view-' + data.capturedAt.replace(/[:.]/g,'-') + '-' + randomBytes(3).toString('hex') + '.flybak';
    await saveNew(path.join(dir,filename), await encrypt(data,await readKey(values.key,true)));
    console.log(JSON.stringify({archive:filename, ...counts}));
  } else {
    const data = await openArchive(values.archive,await readKey(values.key));
    if (mode === 'verify') console.log(JSON.stringify({restored:true, capturedAt:data.capturedAt, ...await verify(data,values)}));
    else {
      const dest = await privatePath(values.output);
      ensure(path.extname(dest).toLowerCase() === '.sql', 'Use a new private .sql file for disaster recovery.');
      await saveNew(dest,sqlDump(data));
      console.log(JSON.stringify({plaintextSqlCreated:true, ...coverage(data)}));
    }
  }
}
main().catch(err => {
  console.error(err instanceof BackupError ? err.message : 'Backup or restore failed. Check private paths, connection and local verification engine.');
  process.exitCode = 1;
});
