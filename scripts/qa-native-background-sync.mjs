import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../apps/reader/src/lib/nativeBackgroundSync.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
let platform = 'web', available = true, calls = [];
let inbox = { materials: [], materialReceipts: [{ id: 'qa-only', revision: 1, material: {} }], activityReceipts: [], batchId: '12345678-1234-1234-1234-123456789abc' };
const bridge = {
  stage: async value => calls.push(['stage', value]), readInbox: async () => inbox,
  ackInbox: async value => calls.push(['ack', value]), requestSync: async () => calls.push(['request']),
  openPushSetup: async value => { calls.push(['push', value]); return { opened: true }; },
  addListener: async (event, callback) => { calls.push(['listen', event]); callback(); return { remove: async () => undefined }; },
};
const module = { exports: {} };
vm.runInNewContext(compiled, { exports: module.exports, module, URL, Error,
  require: name => { assert.equal(name, '@capacitor/core'); return {
    Capacitor: { getPlatform: () => platform, isPluginAvailable: () => available }, registerPlugin: () => bridge,
  }; },
});
const api = module.exports;
assert.equal(api.parseBackgroundDeliveryLink('flyview://material?id=reading-01').id, 'reading-01');
assert.equal(api.parseBackgroundDeliveryLink('flyview://updates').kind, 'updates');
for (const value of [
  'https://material?id=reading-01', 'flyview://user@material?id=reading-01', 'flyview://material:443?id=reading-01',
  'flyview://material/other?id=reading-01', 'flyview://material?id=reading-01&token=private',
  'flyview://material?id=a&id=b', 'flyview://material?id=../a', 'flyview://material?id=a#anything',
  'flyview://updates?token=private', 'flyview://updates#anything', '', undefined,
]) assert.equal(api.parseBackgroundDeliveryLink(value), null);
await api.stageNativeBackgroundSync({ materials: [], activities: [], knownMaterials: [] });
await api.requestNativeBackgroundSync(); assert.equal((await api.readNativeBackgroundInbox()).batchId, null);
assert.equal(calls.length, 0);
platform = 'android'; available = false;
assert.equal(api.supportsNativeBackgroundSync(), false);
available = true;
const read = await api.readNativeBackgroundInbox(); assert.equal(read.materialReceipts.length, 1); assert.equal(read.batchId, inbox.batchId);
await api.ackNativeBackgroundInbox(read.batchId); assert.equal(calls[0][1].batchId, read.batchId);
inbox = { ...inbox, batchId: 'invalid' }; await assert.rejects(api.readNativeBackgroundInbox());
for (const url of [
  'http://fly-view-personal.vercel.app/push.html#ticket', 'https://evil.example/push.html#ticket',
  'https://fly-view-personal.vercel.app:444/push.html#ticket', 'https://user@fly-view-personal.vercel.app/push.html#ticket',
  'https://fly-view-personal.vercel.app/push.html?token=secret#ticket', 'https://fly-view-personal.vercel.app/push.html',
  'https://fly-view-personal.vercel.app/push.html#', 'https://fly-view-personal.vercel.app/other#ticket',
]) await assert.rejects(api.openNativePushSetup(url));
assert.equal((await api.openNativePushSetup('https://fly-view-personal.vercel.app/push.html#qa-one-time-ticket')).opened, true);
console.log('PASS: strict credential-free routes, browser/old native fallback, receipt-only inbox, malformed batches, trusted one-time browser setup. No network or production writes.');
