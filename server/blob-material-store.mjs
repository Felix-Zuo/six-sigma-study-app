import * as blobSdk from "@vercel/blob";
import { materialPollPeriod } from "./material-poll-period.mjs";
import { createHash } from "node:crypto";
import { ApiError, MAX_BODY_BYTES } from "./personal-material.mjs";

async function boundedJson(stream) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk); size += bytes.length;
    if (size > MAX_BODY_BYTES) throw new ApiError(503, "storage_invalid", "云端记录超过读取限制。");
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function createBlobObjectStore({ sdk = blobSdk, env = process.env, signal } = {}) {
  const auth = { ...(env.BLOB_STORE_ID ? { storeId: env.BLOB_STORE_ID } : {}), ...(signal ? { abortSignal: signal } : {}) };
  const readJson = async (pathname) => {
    const result = await sdk.get(pathname, { ...auth, access: "private", useCache: false });
    if (!result) return null;
    if (result.statusCode !== 200 || !result.stream || result.blob.size > MAX_BODY_BYTES) {
      throw new ApiError(503, "storage_invalid", "云端记录暂时无法读取。");
    }
    return { value: await boundedJson(result.stream), etag: result.blob.etag };
  };
  const createJson = async (pathname, value) => {
    try {
      const result = await sdk.put(pathname, JSON.stringify(value), {
        ...auth, access: "private", addRandomSuffix: false, allowOverwrite: false,
        contentType: "application/json", cacheControlMaxAge: 60
      });
      return { created: true, value, etag: result.etag };
    } catch (error) {
      // Handles both an occupied pathname and an acknowledged write whose
      // response was lost. Never infer collision from a provider error string.
      const existing = await readJson(pathname);
      if (existing) return { created: false, ...existing };
      throw error;
    }
  };
  return {
    readJson, createJson,
    async replaceJson(pathname, value, etag) {
      if (!etag) throw new Error("Missing Blob version for conditional update");
      let expected = etag;
      if (etag.startsWith("W/")) {
        // A compressed GET may expose a weak representation ETag. HEAD gives
        // us the storage version needed by If-Match. Keep the comparison to
        // the originally read version even if another device just changed it.
        const metadata = await sdk.head(pathname, auth);
        if (!metadata.etag || metadata.etag.startsWith("W/")) throw new Error("Missing strong Blob version");
        if (metadata.etag !== etag.slice(2)) return { replaced: false, etag: metadata.etag };
        expected = metadata.etag;
      }
      try {
        const result = await sdk.put(pathname, JSON.stringify(value), {
          ...auth, access: "private", addRandomSuffix: false, allowOverwrite: true, ifMatch: expected,
          contentType: "application/json", cacheControlMaxAge: 60
        });
        return { replaced: true, etag: result.etag };
      } catch (error) {
        const current = await readJson(pathname);
        if (current?.etag && current.etag.replace(/^W\//, "") !== expected) return { replaced: false, etag: current.etag };
        throw error;
      }
    },
    // Immutable claims include creates, edits and tombstones, even if a writer
    // stopped before replacing its head. Never read personal text just to poll.
    async materialChangeToken(now = Date.now()) {
      const hash = createHash("sha256").update(materialPollPeriod(now));
      let cursor;
      do {
        const page = await sdk.list({ ...auth, prefix: "personal/", limit: 1000, ...(cursor ? {cursor} : {}) });
        for (const blob of page.blobs) {
          if (/\/claims\/b\d+\.json$/.test(blob.pathname)) hash.update(blob.pathname + "\n");
        }
        if (page.hasMore && (!page.cursor || page.cursor === cursor)) throw new ApiError(503, "index_unavailable", "材料索引暂不可用。");
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return hash.digest("hex");
    },
    async listPaths(prefix) {
      const paths = []; let cursor;
      for (let page = 0; page < 20; page++) {
        const result = await sdk.list({...auth, prefix, limit: 100, ...(cursor ? {cursor} : {})});
        paths.push(...result.blobs.map(item => item.pathname));
        if (!result.hasMore) return paths;
        if (!result.cursor || cursor === result.cursor) break;
        cursor = result.cursor;
      }
      throw new ApiError(503, "activity_listing_limit", "学习统计分页过多，不能返回不完整日报。");
    },
    async listHeads(cursor) {
      const result = await sdk.list({ ...auth, prefix: "personal-heads/", limit: 1, ...(cursor ? { cursor } : {}) });
      return { paths: result.blobs.map((item) => item.pathname), cursor: result.hasMore ? result.cursor : undefined, hasMore: result.hasMore };
    }
  };
}
