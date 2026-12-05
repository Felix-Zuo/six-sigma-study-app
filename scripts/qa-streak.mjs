import fs from "node:fs";
import assert from "node:assert/strict";
import { build } from "esbuild";

const store = fs.readFileSync("apps/reader/src/lib/streakStore.ts", "utf8");
const app = fs.readFileSync("apps/reader/src/App.tsx", "utf8");
const home = fs.readFileSync("apps/reader/src/components/PersonalWorkspace.tsx", "utf8");

const checks = [
  ["storage key", store.includes("six-sigma-study:daily-streak:v1")],
  ["base goal", store.includes("defaultBaseGoal = 20")],
  ["legacy eight-word migration", store.includes("storedBaseGoal === 8") && store.includes("currentPlanVersion")],
  ["adjustable daily goal", store.includes("updateDailyBaseGoal") && app.includes('aria-label="每日学习数量"')],
  ["missed days respect chosen limit", store.includes("const calculatedGoal = baseGoal")],
  ["missed days", store.includes("missedDays") && store.includes("daysSinceCheckIn - 1")],
  ["auto check-in", store.includes("checkedInToday: true") && store.includes("lastCheckInDate: current.day")],
  // The 0.10 reading home shows today's count and links to Review. Streak and
  // check-in status now live in Review; do not require the removed home layout.
  ["home progress and review entry", app.includes("goal={dailyStats.goal}") && app.includes("completed={dailyStats.completed}") &&
    home.includes("onClick={()=>onNavigate('vocab')}") && home.includes('aria-label={`今日完成 ${completed}，目标 ${goal}`}')],
  ["review streak and check-in status", app.includes('aria-label="今日学习状态"') &&
    app.includes('dailyStats.checkedInToday ? "今日计划已完成" : `连续学习 ${dailyStats.streak} 天`')],
  ["vocab status", app.includes("开始今日学习") && app.includes("今日计划已完成")]
];

const failed = checks.filter(([, ok]) => !ok);
if (failed.length > 0) {
  console.error(JSON.stringify({ ok: false, failed: failed.map(([name]) => name) }, null, 2));
  process.exit(1);
}

// Execute the actual state transitions as well as checking the visible route.
// Local synthetic storage only; no real browser profile or cloud account.
const compiled = await build({ entryPoints: ["apps/reader/src/lib/streakStore.ts"], bundle: true,
  write: false, format: "esm", platform: "node" });
const api = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`);
const day = new Date(2026, 11, 2, 12), tomorrow = new Date(2026, 11, 3, 12);
let stats = api.normalizeDailyStats(undefined, day);
assert.equal(stats.goal, 20); assert.equal(stats.checkedInToday, false);
const migrated = api.normalizeDailyStats({ baseGoal: 8, goal: 8 }, day);
assert.equal(migrated.baseGoal, 20); assert.equal(migrated.goal, 20);
stats = api.updateDailyBaseGoal(stats, 30, day); assert.equal(stats.goal, 30);
stats = api.recordDailyReviewCompletion(stats, 1, day, 2);
assert.equal(stats.completed, 1); assert.equal(stats.checkedInToday, false);
stats = api.recordDailyReviewCompletion(stats, 1, day, 2);
assert.equal(stats.checkedInToday, true); assert.equal(stats.streak, 1); assert.equal(stats.lastCheckInDate, "2026-12-02");
stats = api.recordDailyReviewCompletion(stats, 1, day, 2); assert.equal(stats.streak, 1); assert.equal(stats.completed, 3);
stats = api.recordDailyReviewCompletion(stats, 1, tomorrow, 1);
assert.equal(stats.streak, 2); assert.equal(stats.lastCheckInDate, "2026-12-03");
const missed = api.normalizeDailyStats(stats, new Date(2026, 11, 20, 12));
assert.equal(missed.streak, 0); assert.equal(missed.completed, 0); assert.equal(missed.goal, missed.baseGoal);
const local = new Map(); const previousWindow = globalThis.window;
try {
  globalThis.window = { localStorage: { getItem: key => local.get(key) ?? null, setItem: (key, value) => local.set(key, value) } };
  assert.equal(api.persistDailyStats(stats), true);
  assert.deepEqual(api.loadDailyStats(tomorrow), stats);
} finally { if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow; }
console.log(JSON.stringify({ ok: true, checks: [...checks.map(([name]) => name),
  "actual completion threshold, once-per-day check-in and consecutive-day continuation",
  "missed-day streak reset, bounded catch-up and persisted reload"] }, null, 2));
