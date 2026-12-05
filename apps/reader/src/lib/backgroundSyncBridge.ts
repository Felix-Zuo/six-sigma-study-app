import { getSavedConnection } from './appUpdates';
import { acknowledgeMaterialsSynced, applyRemoteMaterials, isPersonalMaterialCardEnrichment, listPendingMaterials, listPersonalMaterials, personalLibraryChangedEvent, validatePersonalMaterial } from './personalLibrary';
import { acknowledgeLearningActivity, getLocalLearningActivity, learningActivityChangedEvent, listPendingLearningActivity } from './learningActivity';
import { ackNativeBackgroundInbox, listenNativeBackgroundSync, readNativeBackgroundInbox, requestNativeBackgroundSync, stageNativeBackgroundSync, supportsNativeBackgroundSync } from './nativeBackgroundSync';

const origin = 'https://fly-view-personal.vercel.app';
let importing: Promise<{ applied: number; conflicts: number }> | undefined;

/** Import durable Android delivery before opening a notification, including offline. */
export function mergeNativeBackgroundInbox(): Promise<{ applied: number; conflicts: number }> {
  if (importing) return importing;
  const work = (async () => {
    if (!supportsNativeBackgroundSync()) return { applied: 0, conflicts: 0 };
    const connection = await getSavedConnection();
    if (!connection || connection.endpoint !== origin) return { applied: 0, conflicts: 0 };
    const inbox = await readNativeBackgroundInbox();
    if (!inbox.batchId) return { applied: 0, conflicts: 0 };
    if (inbox.materials.length > 20_000 || inbox.materialReceipts.length > 20_000 || inbox.activityReceipts.length > 4_000) throw new Error('后台接收内容过多，已保留缓存以便重试。');
    // Validate the whole batch before acknowledging any local pending revision.
    const materials = inbox.materials.map(validatePersonalMaterial);
    const receipts = inbox.materialReceipts.map(receipt => {
      const material = validatePersonalMaterial(receipt.material);
      if (material.id !== receipt.id || material.revision !== receipt.revision) throw new Error('后台材料确认不匹配，本机待发内容已保留。');
      return { id: receipt.id, revision: receipt.revision, material };
    });
    const local = new Map((await listPersonalMaterials({ includeDeleted: true })).map(material => [material.id, material]));
    const acceptableReceipts = receipts.filter(receipt => {
      const stored = local.get(receipt.id);
      if (!stored || receipt.revision > stored.revision) return false;
      return receipt.revision < stored.revision || isPersonalMaterialCardEnrichment(stored, receipt.material);
    });
    for (const receipt of inbox.activityReceipts) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(receipt.day) || !Number.isFinite(Date.parse(receipt.day))
        || typeof receipt.deviceId !== 'string' || !receipt.deviceId || !Number.isSafeInteger(receipt.revision) || receipt.revision < 1) throw new Error('后台学习记录确认无效，本机记录已保留。');
    }
    const assertConnection = async () => {
      const current = await getSavedConnection();
      if (!current || current.endpoint !== connection.endpoint || current.token !== connection.token) throw new Error('个人空间连接已改变，已停止导入后台内容。');
    };
    await assertConnection();
    await acknowledgeMaterialsSynced(acceptableReceipts);
    // A known server ancestor must not conflict with or revive a later offline edit.
    const pending = new Map((await listPendingMaterials()).map(material => [material.id, material.baseRevision]));
    const candidates = materials.filter(material => !pending.has(material.id) || material.revision > pending.get(material.id)!);
    await assertConnection();
    const applied = await applyRemoteMaterials(candidates);
    for (const receipt of inbox.activityReceipts) {
      const activity = await getLocalLearningActivity(receipt.day);
      if (activity?.deviceId === receipt.deviceId && receipt.revision <= activity.revision) {
        await assertConnection(); await acknowledgeLearningActivity(receipt.day, receipt.revision);
      }
    }
    await assertConnection();
    await ackNativeBackgroundInbox(inbox.batchId);
    return { applied: applied.applied.length, conflicts: applied.conflicts.length };
  })().finally(() => { if (importing === work) importing = undefined; });
  importing = work; return work;
}

/** Mirror committed queues promptly; a paused WebView cannot run its own timers. */
export function startNativeBackgroundQueue(onInbox: () => void): () => void {
  if (!supportsNativeBackgroundSync()) return () => undefined;
  let stopped = false; let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false; let again = false; let previous = '';
  const stage = async () => {
    if (stopped) return;
    if (running) { again = true; return; }
    running = true;
    try {
      const connection = await getSavedConnection();
      if (!connection || connection.endpoint !== origin) { previous = ''; return; }
      const [pending, activities, known] = await Promise.all([listPendingMaterials(), listPendingLearningActivity(), listPersonalMaterials({ includeDeleted: true })]);
      const payload = { materials: pending.map(({ baseRevision, ...material }) => ({ material, baseRevision })), activities,
        knownMaterials: known.map(({ id, revision }) => ({ id, revision })) };
      const signature = JSON.stringify(payload);
      if (stopped || signature === previous) return;
      const current = await getSavedConnection();
      if (!current || current.token !== connection.token || current.endpoint !== origin) return;
      await stageNativeBackgroundSync(payload); previous = signature;
      await requestNativeBackgroundSync();
    } catch {
      // Keep the durable JS queues and retry on the next resume or change.
      previous = '';
      window.dispatchEvent(new CustomEvent('fly-view-storage-error', { detail: { message: '后台同步队列尚未保存，学习内容仍在本机；请保持应用打开后重试' } }));
    } finally { running = false; if (again && !stopped) { again = false; queue(); } }
  };
  const queue = () => { if (stopped) return; if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = undefined; void stage(); }, 100); };
  const visible = () => { if (document.visibilityState === 'visible') queue(); };
  const listener = listenNativeBackgroundSync(() => { if (!stopped) onInbox(); });
  window.addEventListener(personalLibraryChangedEvent, queue); window.addEventListener(learningActivityChangedEvent, queue);
  window.addEventListener('online', queue); window.addEventListener('focus', queue);
  // Connection success emits this event even when the cloud is empty.
  window.addEventListener('fly-view-personal-sync-status', queue);
  document.addEventListener('visibilitychange', visible); queue();
  return () => { stopped = true; if (timer) clearTimeout(timer); void listener.then(handle => handle.remove()).catch(() => undefined);
    window.removeEventListener(personalLibraryChangedEvent, queue); window.removeEventListener(learningActivityChangedEvent, queue);
    window.removeEventListener('online', queue); window.removeEventListener('focus', queue);
    window.removeEventListener('fly-view-personal-sync-status', queue); document.removeEventListener('visibilitychange', visible); };
}
