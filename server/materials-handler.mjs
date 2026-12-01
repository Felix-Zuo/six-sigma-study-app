import { createBlobObjectStore } from "./blob-material-store.mjs";
import { released } from "./daily-delivery.mjs";
import { createPersonalRepository } from "./personal-repository.mjs";
import { ApiError } from "./personal-material.mjs";
import { authenticate, errorResponse, jsonResponse, readJsonRequest, responseHeaders } from "./personal-http.mjs";
import { notifyMaterialCommitted } from "./web-push.mjs";

export function createMaterialsHandler({ env = process.env, storeFactory = createBlobObjectStore, notify = notifyMaterialCommitted } = {}) {
  return async (request) => {
    let headers = new Headers();
    try {
      headers = responseHeaders(request, env);
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      authenticate(request, env);
      if (!["GET", "POST"].includes(request.method)) throw new ApiError(405, "method_not_allowed", "不支持此操作。");
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25000)]);
      const store = storeFactory({ env, signal });
      const repository = createPersonalRepository(store);
      if (request.method === "POST") {
        const committed = await repository.put(await readJsonRequest(request));
        // Notification failure must never turn an already committed material
        // into a failed save. Repeated commits share the same delivery claims.
        await notify(committed.material, { env, storeFactory }).catch(() => undefined);
        return jsonResponse(committed, 200, headers);
      }
      const url = new URL(request.url);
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
