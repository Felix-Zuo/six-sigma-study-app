// Import an inventory and verified local copies into a separately provisioned private database.
// Existing live records always win. A later run can fill a previously unreadable object.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

async function main() {
  const [inventoryFile, directory, connectionFile] = process.argv.slice(2);
  if (!connectionFile || !directory || !inventoryFile) throw Error('Pass inventory.json, verified directory and private connection JSON.');
  const inventory = JSON.parse(await fs.readFile(inventoryFile, 'utf8'));
  assert.ok(Array.isArray(inventory.rows) && inventory.rows.length);
  const root = await fs.realpath(directory);
  const rows = [];
  const known = new Set();
  let separatePackages = 0;
  for (const {path: pathname, size, etag} of inventory.rows) {
    assert.equal(typeof pathname, 'string');
    assert.ok(pathname.split('/').every(part => /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(part)));
    assert.ok(!known.has(pathname)); known.add(pathname);
    if (/^releases\/[a-zA-Z0-9._-]+\.apk$/.test(pathname)) { separatePackages++; continue; }
    assert.ok(pathname.endsWith('.json') && Number.isSafeInteger(size) && size > 0);
    const file = path.resolve(root, ...pathname.split('/'));
    let contents;
    try {
      const resolved = await fs.realpath(file);
      assert.ok(resolved.startsWith(root + path.sep));
      contents = await fs.readFile(resolved);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!contents) { rows.push({pathname, value:null}); continue; }
    assert.equal(contents.length, size, 'Legacy object length mismatch');
    const digest=createHash('md5').update(contents).digest('hex');
    assert.equal(etag.replace(/^W\//,'').replaceAll('"',''), digest, 'Legacy object ETag mismatch');
    const value=JSON.parse(contents.toString('utf8'));
    assert.ok(value !== null, 'A recovered JSON record cannot be the unknown marker');
    rows.push({pathname,value});
  }
  const sql=neon(JSON.parse(await fs.readFile(connectionFile, 'utf8')).url);
  // Test every source object before the single transaction. Preserve newer destination writes.
  const [result] = await sql.transaction([sql`
    WITH incoming AS (
      SELECT x->>'pathname' AS pathname,x->'value' AS value FROM jsonb_array_elements(${JSON.stringify(rows)}::jsonb) AS x
    ), saved AS (
      INSERT INTO fly_view_private.objects AS existing (pathname,value)
        SELECT pathname,value FROM incoming
      ON CONFLICT (pathname) DO UPDATE SET value=excluded.value,version=existing.version+1
        WHERE existing.value='null'::jsonb AND excluded.value <> 'null'::jsonb RETURNING pathname
    )
    SELECT count(*)::int AS touched FROM saved
  `]);
  const [verified]=await sql`
    WITH incoming AS (
      SELECT x->>'pathname' AS pathname,x->'value' AS value FROM jsonb_array_elements(${JSON.stringify(rows)}::jsonb) AS x
    )
    SELECT count(*)::int AS found,
      count(*) FILTER (WHERE i.value<>'null'::jsonb AND t.value=i.value)::int AS exact,
      count(*) FILTER (WHERE t.value='null'::jsonb)::int AS unavailable,
      count(*) FILTER (WHERE t.value<>i.value AND t.value<>'null'::jsonb)::int AS existingPreserved
    FROM incoming i JOIN fly_view_private.objects t ON t.pathname=i.pathname
  `;
  assert.equal(verified.found,rows.length);
  console.log(JSON.stringify({inventory:known.size,separatePackages,matchedLegacyBytes:rows.filter(x=>x.value!==null).length,...result[0],...verified}));
}
main().catch(err => {
  const safe = err instanceof assert.AssertionError ? 'Source or destination validation failed' : 'Read, validation or database operation failed';
  console.error(safe, err.code && /^[A-Z0-9_]{3,30}$/.test(err.code) ? err.code : '');
  process.exitCode=1;
});
