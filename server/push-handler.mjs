import { createBlobObjectStore } from './blob-material-store.mjs';
import { ApiError } from './personal-material.mjs';
import { authenticate, defaultOrigin, errorResponse, jsonResponse, readJsonRequest, responseHeaders } from './personal-http.mjs';
import { createPushTicket, pushPublicKey, pushStatus, registerPush, revokePush, completePushSetup, updateNativePushPolicy, testPushSubscription } from './web-push.mjs';

export function createPushHandler({ env = process.env, storeFactory = createBlobObjectStore, now = () => Date.now(), fetchImpl = fetch } = {}) {
  return async request => {
    let headers = new Headers();
    try {
      headers = responseHeaders(request, env);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      const store = storeFactory({ env, signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]) });
      if (request.method === 'GET') {
        if (new URL(request.url).searchParams.get('action') === 'key') return jsonResponse({ publicKey: await pushPublicKey(store) }, 200, headers);
        authenticate(request, env); return jsonResponse(await pushStatus(store, now()), 200, headers);
      }
      if (request.method !== 'POST') throw new ApiError(405, 'method_not_allowed', '不支持此通知操作。');
      const body = await readJsonRequest(request);
      if (body?.action === 'ticket') {
        authenticate(request, env);
        return jsonResponse(await createPushTicket(store, now(), body.source ?? 'browser'), 200, headers);
      }
      if (body?.action === 'complete' || body?.action === 'native-policy') {
        authenticate(request, env);
        return jsonResponse(body.action === 'complete' ? await completePushSetup(store, body, now())
          : await updateNativePushPolicy(store, body.subscriptionId, body.nativeDaily, now()), 200, headers);
      }
      // Ticket exchange and scoped revocation are accepted only from the real
      // same-origin setup page. Long-lived pairing credentials never enter it.
      if (request.headers.get('origin') !== defaultOrigin || new URL(request.url).origin !== defaultOrigin) throw new ApiError(403, 'push_origin_denied', '请使用应用打开的正式通知设置页。');
      if (body?.action === 'subscribe') return jsonResponse(await registerPush(store, body, now()), 200, headers);
      if (body?.action === 'unsubscribe') return jsonResponse(await revokePush(store, body), 200, headers);
      if (body?.action === 'test') return jsonResponse(await testPushSubscription(store, body, {now:now(),fetchImpl}), 200, headers);
      throw new ApiError(400, 'invalid_push_action', '通知操作无效。');
    } catch (error) { return errorResponse(error, headers); }
  };
}
