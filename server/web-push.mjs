import { selectPushIdentity } from "./push-identity.mjs";
import * as webpush from 'web-push';
import { createHash, randomBytes, createHmac, timingSafeEqual, ECDH } from 'node:crypto';
import { createPersonalObjectStore } from './personal-object-store.mjs';
import { ApiError } from './personal-material.mjs';
import { dailyTasksEnabled, released } from './daily-delivery.mjs';
import { defaultOrigin } from './personal-http.mjs';

const ROOT = 'web-push/';
const hash = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const fail = (message = '通知登记无效，请从应用重新开启。') => new ApiError(400, 'invalid_push_registration', message);
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/;
const providerHosts = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']);

export function validatePushSubscription(value, now = Date.now()) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.endpoint !== 'string' || value.endpoint.length > 2048) throw fail();
  let url; try { url = new URL(value.endpoint); } catch { throw fail(); }
  if (url.protocol !== 'https:' || !providerHosts.has(url.hostname) || url.username || url.password || url.hash || (url.port && url.port !== '443') || url.pathname === '/') throw fail('仅支持 Chrome、Firefox 和 Apple 的正式通知服务。');
  const decode = (text, length) => {
    if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text)) throw fail();
    const bytes = Buffer.from(text, 'base64url');
    if (bytes.length !== length || bytes.toString('base64url') !== text) throw fail();
    return bytes;
  };
  if (!value.keys || decode(value.keys.p256dh, 65)[0] !== 4) throw fail();
  try { ECDH.convertKey(Buffer.from(value.keys.p256dh, 'base64url'), 'prime256v1'); } catch { throw fail(); }
  decode(value.keys.auth, 16);
  const expirationTime = value.expirationTime ?? null;
  if (expirationTime !== null && (!Number.isSafeInteger(expirationTime) || expirationTime <= now)) throw fail('浏览器通知订阅已过期，请重新开启。');
  return { endpoint: url.href, expirationTime, keys: { p256dh: value.keys.p256dh, auth: value.keys.auth } };
}

async function registry(store) {
  const record = await store.readJson(ROOT + 'subscriptions.json');
  if (!record) return { value: { version: 1, subscriptions: {} }, etag: null };
  if (record.value?.version !== 1 || !record.value.subscriptions || typeof record.value.subscriptions !== 'object') throw new ApiError(503, 'push_store_invalid', '通知登记暂时不可用。');
  return record;
}
async function updateRegistry(store, update) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const record = await registry(store);
    const next = structuredClone(record.value);
    const result = update(next.subscriptions);
    const written = record.etag
      ? await store.replaceJson(ROOT + 'subscriptions.json', next, record.etag)
      : await store.createJson(ROOT + 'subscriptions.json', next);
    if (written.replaced || written.created) return result;
  }
  throw new ApiError(409, 'push_busy', '通知设置正在更新，请稍后重试。');
}
async function vapid(store, create = false) {
  let record = await store.readJson(ROOT + 'vapid.json');
  if (!record && create) record = await store.createJson(ROOT + 'vapid.json', webpush.generateVAPIDKeys());
  if (!record?.value?.publicKey || !record.value.privateKey) throw new ApiError(503, 'push_not_initialized', '请先从应用中的云端通知入口开始设置。');
  return record.value;
}
export async function pushPublicKey(store) { return (await vapid(store)).publicKey; }
export async function pushStatus(store, now = Date.now()) {
  const records = Object.values((await registry(store)).value.subscriptions);
  return { activeSubscriptions: records.filter(record => !record.subscription.expirationTime || record.subscription.expirationTime > now).length };
}
export async function createPushTicket(store, now = Date.now(), source = 'browser') {
  if (!['android', 'browser'].includes(source)) throw fail();
  const keys = await vapid(store, true), ticket = secret(), expiresAt = now + 5 * 60_000;
  await store.createJson(ROOT + `tickets/${hash(ticket)}.json`, { expiresAt, fingerprint: null, source });
  return { setupUrl: `${defaultOrigin}/push.html#ticket=${ticket}`, expiresAt: new Date(expiresAt).toISOString(), publicKey: keys.publicKey };
}
export async function inspectPushTicket(store, ticket, now = Date.now()) {
  if (!tokenPattern.test(ticket ?? '')) throw fail();
  const record = await store.readJson(ROOT + `tickets/${hash(ticket)}.json`);
  if (!record || record.value.expiresAt <= now) throw new ApiError(410, 'push_ticket_expired', '设置链接已过期，请回应用重新开启。');
  return { publicKey: await pushPublicKey(store), used: !!record.value.fingerprint };
}

export async function verifyPushReceipt(store, input, now = Date.now()) {
  if (!/^[a-f0-9]{64}$/.test(input?.id ?? '') || !tokenPattern.test(input?.revokeToken ?? '')) throw fail();
  const record = (await registry(store)).value.subscriptions[input.id];
  const registered = !!record && (!record.subscription.expirationTime || record.subscription.expirationTime > now)
    && timingSafeEqual(Buffer.from(record.revokeHash, 'hex'), Buffer.from(hash(input.revokeToken), 'hex'));
  return { registered };
}

export async function registerPush(store, input, now = Date.now()) {
  if (!tokenPattern.test(input?.ticket ?? '')) throw fail();
  const subscription = validatePushSubscription(input.subscription, now);
  const keys = await vapid(store);
  if ((store.recoveryIdentity || input.applicationServerKey !== undefined) && input.applicationServerKey !== keys.publicKey) {
    throw new ApiError(409, 'push_key_changed', '通知密钥已经更新，请从应用重新连接这个浏览器。');
  }
  const fingerprint = hash(JSON.stringify(subscription));
  const ticketPath = ROOT + `tickets/${hash(input.ticket)}.json`;
  let accepted = false, source = 'browser';
  for (let attempt = 0; attempt < 5; attempt++) {
    const ticket = await store.readJson(ticketPath);
    if (!ticket || ticket.value.expiresAt <= now) throw new ApiError(410, 'push_ticket_expired', '设置链接已过期，请回应用重新开启。');
    source = ticket.value.source === 'android' ? 'android' : 'browser';
    if (ticket.value.fingerprint) {
      if (ticket.value.fingerprint !== fingerprint) throw new ApiError(409, 'push_ticket_used', '设置链接已使用，请回应用重新开启。');
      accepted = true; break; // Retry of the exact same subscription is idempotent.
    }
    const written = await store.replaceJson(ticketPath, { ...ticket.value, fingerprint }, ticket.etag);
    if (written.replaced) { accepted = true; break; }
  }
  if (!accepted) throw new ApiError(409, 'push_busy', '通知设置正在更新，请重试。');
  const id = hash(subscription.endpoint);
  const revokeToken = createHmac('sha256', keys.privateKey).update(`${input.ticket}:${id}`).digest('base64url');
  await updateRegistry(store, records => {
    if (!records[id] && Object.keys(records).length >= 20) throw fail('已登记 20 个浏览器，请先关闭不用的通知订阅。');
    records[id] = { ...records[id], subscription, source, nativeDaily: source === 'android' ? records[id]?.nativeDaily : undefined, revokeHash: hash(revokeToken), createdAt: records[id]?.createdAt ?? now, updatedAt: now };
  });
  const completionTicket = createHmac('sha256', keys.privateKey).update(`complete:${input.ticket}:${id}`).digest('base64url');
  await store.createJson(ROOT + `completions/${hash(completionTicket)}.json`, { subscriptionId: id, expiresAt: now + 10 * 60_000 });
  return { id, revokeToken, subscribed: true, publicKey: keys.publicKey, ...(source === 'android' ? {completionUrl: `flyview://push-ready?ticket=${completionTicket}`} : {}) };
}

function nativeDailyPolicy(value, now) {
  if (!value || typeof value.article !== 'boolean' || typeof value.report !== 'boolean' || typeof value.notificationsAllowed !== 'boolean'
    || Object.keys(value).some(key => !['article','report','notificationsAllowed'].includes(key))) throw fail('本机提醒状态无效。');
  // These booleans must include native notification permission. Old snapshots
  // expire so revoking OS permission cannot permanently suppress Web Push.
  return { article: value.notificationsAllowed && value.article, report: value.notificationsAllowed && value.report, notificationsAllowed: value.notificationsAllowed, observedAt: now };
}
export async function updateNativePushPolicy(store, subscriptionId, policy, now = Date.now()) {
  if (!/^[a-f0-9]{64}$/.test(subscriptionId ?? '')) throw fail();
  const checked = nativeDailyPolicy(policy, now);
  await updateRegistry(store, records => {
    if (!records[subscriptionId] || records[subscriptionId].source !== 'android') throw new ApiError(410, 'push_registration_missing', '这台浏览器的应用通知登记已失效，请重新开启。');
    records[subscriptionId].nativeDaily = checked;
  });
  return { browserRegistered: true, subscriptionId };
}
export async function completePushSetup(store, input, now = Date.now()) {
  if (!tokenPattern.test(input?.ticket ?? '')) throw fail();
  const ticket = await store.readJson(ROOT + `completions/${hash(input.ticket)}.json`);
  if (!ticket || ticket.value.expiresAt <= now) throw new ApiError(410, 'push_completion_expired', '完成链接已过期，请重新确认浏览器通知。');
  const id = ticket.value.subscriptionId, record = (await registry(store)).value.subscriptions[id];
  if (!record || (record.subscription.expirationTime && record.subscription.expirationTime <= now)) throw new ApiError(410, 'push_registration_missing', '浏览器通知登记已失效，请重新开启。');
  if (record.source === 'android') return updateNativePushPolicy(store, id, input.nativeDaily ?? {article:false,report:false,notificationsAllowed:false}, now);
  return { browserRegistered: true, subscriptionId: id };
}

/** Management token can only test/revoke its own subscription, never read content. */
export async function testPushSubscription(store, input, { now = Date.now(), fetchImpl = fetch } = {}) {
  if (!/^[a-f0-9]{64}$/.test(input?.id ?? '') || !tokenPattern.test(input?.revokeToken ?? '')) throw fail();
  let record;
  await updateRegistry(store, records => {
    record = records[input.id];
    if (!record) throw new ApiError(410, 'push_registration_missing', '请先登记这个浏览器。');
    if (!timingSafeEqual(Buffer.from(record.revokeHash, 'hex'), Buffer.from(hash(input.revokeToken), 'hex'))) throw new ApiError(403, 'push_test_denied', '无法测试这个浏览器的通知。');
    if (record.lastTestAt && now - record.lastTestAt < 30_000) throw new ApiError(429, 'push_test_wait', '请等半分钟再发送测试通知。');
    record.lastTestAt = now;
  });
  const subscription = validatePushSubscription(record.subscription, now), keys = await vapid(store);
  const details = webpush.generateRequestDetails(subscription, JSON.stringify({v:1,kind:'test'}), {TTL:300,urgency:'high',topic:'fly-view-registration-test',contentEncoding:'aes128gcm',vapidDetails:{subject:defaultOrigin,...keys}});
  const response = await fetchImpl(details.endpoint,{method:'POST',headers:details.headers,body:details.body,redirect:'error',signal:AbortSignal.timeout(5000)});
  await response.body?.cancel();
  if (response.status === 404 || response.status === 410) {
    await updateRegistry(store, records => { if(records[input.id]?.revokeHash === record.revokeHash) delete records[input.id]; });
    throw new ApiError(410,'push_registration_missing','浏览器订阅已失效，请重新开启。');
  }
  if (!response.ok) throw new ApiError(503,'push_test_unavailable','通知服务暂未接收测试消息，请稍后再试。');
  return {accepted:true};
}
export async function revokePush(store, input) {
  if (!/^[a-f0-9]{64}$/.test(input?.id ?? '') || !tokenPattern.test(input?.revokeToken ?? '')) throw fail();
  await updateRegistry(store, records => {
    const record = records[input.id];
    if (!record) return;
    if (!timingSafeEqual(Buffer.from(record.revokeHash, 'hex'), Buffer.from(hash(input.revokeToken), 'hex'))) throw new ApiError(403, 'push_revoke_denied', '无法关闭这个浏览器的通知。');
    delete records[input.id];
  });
  return { subscribed: false };
}

async function claimDelivery(store, path, now) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const record = await store.readJson(path);
    if (record && (record.value.state === 'sent' || record.value.state === 'expired' || record.value.attempts >= 3)) return null;
    // A queue retry can arrive before the provider backoff or another sender's
    // lease ends. It must remain pending rather than acknowledge the queue job.
    if (record?.value.nextAttemptAt > now) return { pending: true };
    const value = { state: 'sending', attempts: (record?.value.attempts ?? 0) + 1, nextAttemptAt: now + 60_000 };
    const write = record ? await store.replaceJson(path, value, record.etag) : await store.createJson(path, value);
    if (write.replaced || write.created) return { value, etag: write.etag };
  }
  return { pending: true };
}

/** Private storage + authenticated caller only. Payload never contains article text or titles. */
export async function notifyMaterialCommitted(material, { env = process.env, storeFactory = createPersonalObjectStore, now = Date.now(), fetchImpl = fetch } = {}) {
  const result = { sent: 0, skipped: 0, failed: 0, expired: 0 };
  const dailyKind = /^daily-(reading|report)-\d{4}-\d\d-\d\d$/.exec(material?.id)?.[1];
  if (dailyKind && !dailyTasksEnabled(env)) return result;
  if (!safeId.test(material?.id ?? '') || !Number.isSafeInteger(material?.revision) || material.revision < 1
    || material.deletedAt || !released(material, now) || !`${material.textEn ?? ''}${material.textZh ?? ''}`.trim()) return result;
  const signal = AbortSignal.timeout(8000);
  const store = await selectPushIdentity(storeFactory({ env, signal }), env);
  const records = Object.entries((await registry(store)).value.subscriptions);
  if (!records.length) return result;
  const keys = await vapid(store);
  await Promise.all(records.map(async ([id, record]) => {
    let claim, deliveryPath;
    try {
      if (record.source === 'android' && dailyKind && record.nativeDaily?.observedAt <= now
        && now - record.nativeDaily.observedAt < 30 * 60_000 && record.nativeDaily[dailyKind === 'reading' ? 'article' : 'report']) {
        result.skipped++; return;
      }
      if (record.subscription.expirationTime && record.subscription.expirationTime <= now) {
        await updateRegistry(store, subscriptions => { if (subscriptions[id]?.updatedAt === record.updatedAt) delete subscriptions[id]; }); result.expired++; return;
      }
      const subscription = validatePushSubscription(record.subscription, now);
      // A daily report is one arrival per day; late statistics can update its
      // contents without issuing another alert. Keep the original revision-1
      // key so reports already delivered by the previous release stay deduped.
      const deliveryId = hash(`${material.id}:${dailyKind === 'report' ? 1 : material.revision}:${id}`);
      deliveryPath = ROOT + `deliveries/${deliveryId}.json`;
      claim = await claimDelivery(store, deliveryPath, now);
      if (!claim) { result.skipped++; return; }
      if (claim.pending) { result.failed++; return; }
      const payload = JSON.stringify({ v: 1, materialId: material.id, revision: material.revision });
      const request = webpush.generateRequestDetails(subscription, payload, { TTL: 24 * 3600, urgency: 'normal', topic: deliveryId.slice(0, 32), contentEncoding: 'aes128gcm', vapidDetails: { subject: defaultOrigin, ...keys } });
      // Validate again at the outgoing boundary and never follow redirects.
      if (request.endpoint !== subscription.endpoint) throw fail();
      const response = await fetchImpl(request.endpoint, { method: 'POST', headers: request.headers, body: request.body, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]) });
      const expired = response.status === 404 || response.status === 410;
      const delivered = response.status >= 200 && response.status < 300;
      await response.body?.cancel();
      await store.replaceJson(deliveryPath, { ...claim.value, state: delivered ? 'sent' : expired ? 'expired' : 'retry', nextAttemptAt: now + Math.min(15 * 60_000, 60_000 * 2 ** claim.value.attempts) }, claim.etag);
      if (expired) { await updateRegistry(store, subscriptions => { if (subscriptions[id]?.updatedAt === record.updatedAt) delete subscriptions[id]; }); result.expired++; }
      else if (delivered) result.sent++;
      else result.failed++;
    } catch {
      result.failed++;
      // An unacknowledged send retains its lease. A later call may retry it;
      // the stable provider Topic and notification tag collapse duplicates.
    }
  }));
  return result;
}
