import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { fetchPersonalMaterialById, requestDailyLearningReport, PersonalSyncError, subscribePersonalSyncStatus } from './personalSync';
import { syncLearningActivity } from './learningActivitySync';
import { listPersonalMaterials, type PersonalMaterial } from './personalLibrary';

export type DailyLearningKind = 'article' | 'report' | 'plan';
export type DailyLearningEntry = { phase: 'loading' | 'waiting' | 'not-connected' | 'offline' | 'error' | 'ready'; message?: string; material?: PersonalMaterial };
export function dailyLearningDate(now = new Date()): string { return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10); }
export function dailyLearningMaterialId(kind: DailyLearningKind, date: string): string { return kind === 'plan' ? 'fly-learning-plan-v1' : `daily-${kind === 'article' ? 'reading' : 'report'}-${date}`; }
export function dailyLearningReleaseTime(kind: 'article' | 'report', date: string): number { return Date.parse(`${date}T${kind === 'article' ? '07:30' : '16:30'}:00+08:00`); }

let entries: Record<string, DailyLearningEntry> = {};
const listeners = new Set<(state: Record<string, DailyLearningEntry>) => void>();
const pending = new Map<string, Promise<PersonalMaterial | null>>();
const attempts = new Map<string, number>();
function publish(id: string, entry: DailyLearningEntry) {
  entries = { ...entries, [id]: entry };
  // Retain only the current slots and a few explicitly requested historical slots.
  if (Object.keys(entries).length > 12) entries = Object.fromEntries(Object.entries(entries).slice(-12));
  for (const listener of listeners) listener(entries);
}
export function subscribeDailyLearningSync(listener: (state: Record<string, DailyLearningEntry>) => void): () => void {
  listeners.add(listener); listener(entries); return () => { listeners.delete(listener); };
}

/** Shared by foreground scheduling and notification opening, with one request per ID. */
export function fetchDailyLearningMaterial(id: string): Promise<PersonalMaterial | null> {
  const running = pending.get(id); if (running) return running;
  const work = (async () => {
    publish(id, { phase: 'loading' });
    try {
      let material = await fetchPersonalMaterialById(id);
      const today = dailyLearningDate();
      if (!material && id === dailyLearningMaterialId('report', today) && Date.now() >= dailyLearningReleaseTime('report', today)) {
        // A local deletion is intentional even when it has not reached the server.
        const local = (await listPersonalMaterials({ includeDeleted: true })).find(item => item.id === id);
        if (local?.deletedAt) throw new PersonalSyncError('deleted', '这份回顾已删除。');
        const stats = await syncLearningActivity();
        if (stats.status !== 'synced') throw new PersonalSyncError(stats.status === 'offline' ? 'offline' : 'not-connected', '学习记录还保存在本机，连接恢复后再整理回顾。');
        // The server also requires useful, acknowledged evidence. Empty initial
        // snapshots return pending instead of creating an immutable empty report.
        const created = await requestDailyLearningReport(today);
        if (created) material = await fetchPersonalMaterialById(id);
      }
      publish(id, { phase: material ? 'ready' : 'waiting', ...(material ? { material } : {}) });
      return material;
    } catch (error) {
      const code = error instanceof PersonalSyncError ? error.code : 'network';
      publish(id, { phase: ['not-connected', 'auth', 'invalid-pairing'].includes(code) ? 'not-connected' : code === 'offline' ? 'offline' : code === 'not-ready' ? 'waiting' : 'error',
        message: error instanceof Error ? error.message : '内容暂未更新，稍后会重试。' });
      throw error;
    }
  })().finally(() => { if (pending.get(id) === work) pending.delete(id); });
  pending.set(id, work); return work;
}

/** Runs at the app root, including while the reader or material library is open. */
export function startDailyLearningAutoSync(): () => void {
  let disposed = false;
  const run = (force = false) => {
    if (disposed || document.visibilityState === 'hidden') return;
    const day = dailyLearningDate(); const now = Date.now();
    for (const kind of ['article', 'report', 'plan'] as const) {
      if (kind !== 'plan' && now < dailyLearningReleaseTime(kind, day)) continue;
      const id = dailyLearningMaterialId(kind, day); const previous = attempts.get(id);
      if (!force && previous !== undefined && now >= previous && now - previous < 60_000) continue;
      attempts.set(id, now);
      void fetchDailyLearningMaterial(id).catch(() => undefined);
    }
    for (const id of attempts.keys()) if (!id.includes(day) && id !== 'fly-learning-plan-v1') attempts.delete(id);
  };
  const resume = () => run(true);
  const visible = () => { if (document.visibilityState === 'visible') resume(); };
  const timer = window.setInterval(() => run(), 15_000);
  window.addEventListener('online', resume); window.addEventListener('focus', resume);
  document.addEventListener('visibilitychange', visible);
  const unsubscribe = subscribePersonalSyncStatus(status => {
    if (status.phase === 'synced' || status.phase === 'conflict') run(true);
    if (status.phase === 'not-connected') attempts.clear();
  });
  const native = Capacitor.isNativePlatform() ? CapacitorApp.addListener('appStateChange', state => { if (state.isActive) resume(); }).catch(() => null) : Promise.resolve(null);
  run(true);
  return () => { disposed = true; clearInterval(timer); unsubscribe(); window.removeEventListener('online', resume); window.removeEventListener('focus', resume); document.removeEventListener('visibilitychange', visible); void native.then(handle => handle?.remove()); };
}
