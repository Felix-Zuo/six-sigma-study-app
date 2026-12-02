import { createPersonalObjectStore } from "./personal-object-store.mjs";
import { released } from "./daily-delivery.mjs";
import { createPersonalRepository } from "./personal-repository.mjs";
import { ApiError } from "./personal-material.mjs";
import { authenticate, errorResponse, jsonResponse, readJsonRequest, responseHeaders } from "./personal-http.mjs";
import { notifyMaterialCommitted } from "./web-push.mjs";

export function createMaterialsHandler({ env = process.env, storeFactory = createPersonalObjectStore, notify = notifyMaterialCommitted } = {}) {
  return async (request) => {
    let headers = new Headers();
    try {
      headers = responseHeaders(request, env);
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      authenticate(request, env);
      if (!["GET", "POST"].includes(request.method)) throw new ApiError(405, "method_not_allowed", "不支持此操作。");
      const url = new URL(request.url);
      if (request.method === "GET" && url.searchParams.get("connection") === "check") {
        return jsonResponse({ paired: true }, 200, headers);
      }
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25000)]);
      const store = storeFactory({ env, signal });
      const repository = createPersonalRepository(store);
      if (request.method === "POST") {
        const submission = await readJsonRequest(request);
        const committed = await repository.put(submission);
        // Notification failure must never turn an already committed material
        // into a failed save. Repeated commits share the same delivery claims.
        await notify(committed.material, { env, storeFactory }).catch(() => undefined);
        // Older Android workers compare the receipt against the fields they sent.
        // The complete stored shelf is delivered on the subsequent library pull.
        if (!submission.material.shelf && committed.material.shelf) {
          const { shelf, ...material } = committed.material;
          return jsonResponse({ ...committed, material }, 200, headers);
        }
        return jsonResponse(committed, 200, headers);
      }
      if (url.searchParams.get("changeToken") === "1") {
        return jsonResponse({ token: await store.materialChangeToken() }, 200, headers);
      }
      if (url.searchParams.has("id")) {
        const material = await repository.get(url.searchParams.get("id"));
        const visible = material && (released(material) || url.searchParams.get("includeScheduled") === "1");
        return jsonResponse({ materials: visible ? [material] : [], hasMore: false }, 200, headers);
      }
      const cursor = url.searchParams.get("cursor") || undefined;
      const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : undefined;
      const page = await repository.list({ cursor, limit });
      return jsonResponse({ ...page, materials: page.materials.filter(material => released(material)) }, 200, headers);
    } catch (error) { return errorResponse(error, headers); }
  };
}
