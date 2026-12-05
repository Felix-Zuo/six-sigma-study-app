import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../apps/reader/src/lib/dailyReminders.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const module = { exports: {} };
let platform = 'web';
let available = true;
const calls = [];
const native = {
  getStatus: async () => ({ supported: true }),
  configure: async options => { calls.push(options); return options; },
  requestNotificationPermission: async () => { calls.push('permission'); return {}; },
  openExactAlarmSettings: async () => { calls.push('exact'); return {}; },
};
vm.runInNewContext(compiled, { exports: module.exports, module, URL, Date,
  require: name => { assert.equal(name, '@capacitor/core'); return {
    Capacitor: { getPlatform: () => platform, isPluginAvailable: () => available }, registerPlugin: () => native,
  }; },
});
const api = module.exports;
for (const kind of ['article', 'report']) {
  const target = api.parseDailyReminderLink(`flyview://daily?kind=${kind}&date=2026-12-02`);
  assert.equal(target.kind, kind); assert.equal(target.date, '2026-12-02');
}
assert.equal(api.parseDailyReminderLink('flyview://daily?kind=article&date=2028-02-29').date, '2028-02-29');
for (const bad of [
  'https://daily?kind=article&date=2026-12-02', 'flyview://evil?kind=article&date=2026-12-02',
  'flyview://user@daily?kind=article&date=2026-12-02', 'flyview://daily:3000?kind=article&date=2026-12-02',
  'flyview://daily/wrong?kind=article&date=2026-12-02', 'flyview://daily?kind=article&date=2026-12-02#token',
  'flyview://daily?kind=article&date=2026-02-29', 'flyview://daily?kind=article&date=2026-11-31',
  'flyview://daily?kind=article&date=2026-13-01', 'flyview://daily?kind=article&date=2026-12-00',
  'flyview://daily?kind=article&date=2026-12-02&kind=report', 'flyview://daily?kind=article&date=2026-12-02&token=abc',
  'flyview://daily?kind=invalid&date=2026-12-02', 'flyview://daily?kind=article', undefined,
]) assert.equal(api.parseDailyReminderLink(bad), null, String(bad));
assert.equal((await api.getDailyReminderStatus()).supported, false);
await assert.rejects(api.setDailyReminders({ article: true, report: true }));
assert.equal(calls.length, 0);
platform = 'android'; available = false;
assert.equal((await api.getDailyReminderStatus()).supported, false);
await assert.rejects(api.requestDailyNotificationPermission());
available = true;
assert.equal((await api.getDailyReminderStatus()).supported, true);
assert.equal(calls.length, 0, 'reading status never requests permissions');
await api.setDailyReminders({ article: true, report: false });
assert.equal(calls[0].article, true); assert.equal(calls[0].report, false);
await assert.rejects(api.setDailyReminders({ article: 'true', report: false }));
await api.requestDailyNotificationPermission(); await api.openDailyExactAlarmSettings();
assert.equal(calls[1], 'permission'); assert.equal(calls[2], 'exact');
console.log('PASS: reminder deep links reject invalid dates/extra parameters; web/old shell fail closed; permission requests require explicit action.');
