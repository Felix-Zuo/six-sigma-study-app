import { neon } from "@neondatabase/serverless";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { ApiError, MAX_BODY_BYTES } from "./personal-material.mjs";
import { materialPollPeriod } from "./material-poll-period.mjs";

const headPrefix = "personal-heads/";
const safeHead = /^personal-heads\/[A-Za-z0-9][A-Za-z0-9._-]{0,179}\.json$/;
const invalidCursor = () => new ApiError(400, "invalid_page", "同步分页已失效，请重新同步。");
const unavailable = () => new ApiError(503, "storage_unrecovered", "此记录的旧版本仍待恢复，已保留原位置。");

function serialize(value) {
  if (!value || typeof value !== "object") throw new Error("Expected a private JSON record");
  const data = JSON.stringify(value);
  if (Buffer.byteLength(data) > MAX_BODY_BYTES) throw new ApiError(413, "too_large", "云端记录超过大小限制。");
  return data;
}

function record(row) {
  if (!row) return null;
  if (row.value === null) throw unavailable();
  return { value: row.value, etag: String(row.version) };
}

// A continuation must not expose a scheduled material's identifier or accept a
// foreign table/path. Prefix, version and authentication stay server-controlled.
function sealCursor(pathname, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(pathname, "utf8"), cipher.final()]);
  return "p1." + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

function openCursor(cursor, key) {
  if (cursor === undefined) return "";
  if (typeof cursor !== "string" || !/^p1\.[A-Za-z0-9_-]{40,360}$/.test(cursor)) throw invalidCursor();
  try {
    const bytes = Buffer.from(cursor.slice(3), "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const pathname = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
    if (!safeHead.test(pathname)) throw invalidCursor();
    return pathname;
  } catch { throw invalidCursor(); }
}

export function createPostgresObjectStore({ env = process.env, signal, sql = neon(env.FLY_VIEW_DATABASE_URL) } = {}) {
  const secret = env.FLY_VIEW_SYNC_TOKEN || env.FLY_VIEW_DATABASE_URL;
  if (!secret) throw new Error("Private database cursor secret unavailable");
  const cursorKey = createHash("sha256").update("FLY view material pages v1\0").update(secret).digest();
  const query = (statement, params) => sql.query(statement, params, { fetchOptions: { signal } });
  const readJson = async pathname => record((await query(
    "SELECT value, version::text FROM fly_view_private.objects WHERE pathname = $1", [pathname]))[0]);

  async function pathsAfter(prefix, after, limit) {
    // All application prefixes end in '/'. Under C collation, '0' is its next
    // byte, so both prefix bounds and the continuation share the primary index.
    if (typeof prefix !== "string" || !prefix.endsWith("/")) throw new Error("Invalid private object prefix");
    return query(`SELECT pathname FROM fly_view_private.objects
      WHERE pathname >= $1 AND pathname < $2 AND pathname > $3 ORDER BY pathname LIMIT $4`,
      [prefix, prefix.slice(0, -1) + "0", after, limit]);
  }

  return {
    readJson,
    async createJson(pathname, value) {
      const inserted = await query(`INSERT INTO fly_view_private.objects (pathname, value)
        VALUES ($1, $2::jsonb) ON CONFLICT (pathname) DO NOTHING RETURNING version::text`, [pathname, serialize(value)]);
      if (inserted.length) return { created: true, value, etag: inserted[0].version };
      // Separate statement gets a fresh snapshot after waiting on a competing insert.
      const existing = await readJson(pathname);
      if (!existing) throw new Error("Conflicting record unavailable");
      return { created: false, ...existing };
    },
    async replaceJson(pathname, value, etag) {
      if (typeof etag !== "string" || !/^[1-9][0-9]{0,18}$/.test(etag)) throw new Error("Invalid private object version");
      const updated = await query(`UPDATE fly_view_private.objects SET value = $2::jsonb, version = version + 1
        WHERE pathname = $1 AND version = $3::bigint AND value <> 'null'::jsonb RETURNING version::text`,
        [pathname, serialize(value), etag]);
      if (updated.length) return { replaced: true, etag: updated[0].version };
      const current = await readJson(pathname);
      return { replaced: false, ...(current ? { etag: current.etag } : {}) };
    },
    async listHeads(cursor) {
      const rows = await pathsAfter(headPrefix, openCursor(cursor, cursorKey), 2);
      const path = rows[0]?.pathname;
      const hasMore = rows.length > 1;
      return { paths: path ? [path] : [], hasMore, ...(hasMore ? { cursor: sealCursor(path, cursorKey) } : {}) };
    },
    async missingActivityDays(deviceId) {
      const rows = await query(`SELECT split_part(old.pathname, '/', 3) AS day
        FROM fly_view_private.objects old
        WHERE old.value = 'null'::jsonb AND old.pathname LIKE 'learning-activity/daily/%'
          AND split_part(old.pathname, '/', 4) = $1 || '.json'
          AND NOT EXISTS (SELECT 1 FROM fly_view_private.objects newer
            WHERE newer.pathname = replace(old.pathname, 'learning-activity/daily/', 'learning-activity/recovery-v1/daily/')
              AND newer.value <> 'null'::jsonb)
        ORDER BY old.pathname LIMIT 31`, [deviceId]);
      return rows.map(row => row.day);
    },
    async listPaths(prefix) {
      const paths = []; let after = "";
      for (;;) {
        const rows = await pathsAfter(prefix, after, 201);
        paths.push(...rows.slice(0, 200).map(row => row.pathname));
        if (rows.length <= 200) return paths;
        if (paths.length >= 2000) throw new ApiError(503, "activity_listing_limit", "学习统计分页过多，不能返回不完整日报。");
        after = paths.at(-1);
      }
    },
    async materialChangeToken(now = Date.now()) {
      // PostgreSQL's built-in SHA-256 streams only a digest back to the
      // function. Clearing a recovery marker must also wake a synced device.
      const [row] = await query(`SELECT encode(sha256(convert_to($1::text
        || COALESCE((SELECT string_agg(pathname || chr(10), '' ORDER BY pathname)
          FROM fly_view_private.objects WHERE pathname >= 'personal/' AND pathname < 'personal0'
          AND pathname ~ '/claims/b[0-9]+[.]json$'), '')
        || COALESCE((SELECT string_agg('unrecovered:' || pathname || chr(10), '' ORDER BY pathname)
          FROM fly_view_private.objects WHERE value = 'null'::jsonb
          AND (starts_with(pathname, 'personal/') OR starts_with(pathname, 'personal-heads/'))), '')
        , 'UTF8')), 'hex') AS token`, [materialPollPeriod(now)]);
      return row.token;
    }
  };
}
