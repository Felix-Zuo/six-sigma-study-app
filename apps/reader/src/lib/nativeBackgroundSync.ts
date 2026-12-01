import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { PersonalMaterial } from './personalLibrary';
import type { LearningActivitySnapshot } from './learningActivity';

export type NativeBackgroundState = {
  materials: Array<{ material: PersonalMaterial; baseRevision: number }>;
  activities: LearningActivitySnapshot[];
  knownMaterials: Array<{ id: string; revision: number }>;
};
export type NativeBackgroundInbox = {
  materials: unknown[];
  materialReceipts: Array<{ id: string; revision: number; material: unknown }>;
  activityReceipts: Array<{ day: string; deviceId: string; revision: number }>;
  batchId: string | null;
};
export type BackgroundDeliveryTarget = { kind: 'material'; id: string } | { kind: 'updates' };
interface NativeBackgroundSyncPlugin {
  stage(state: NativeBackgroundState): Promise<void>;
  readInbox(): Promise<NativeBackgroundInbox>;
  ackInbox(options: { batchId: string }): Promise<void>;
  requestSync(): Promise<void>;
  registerPushSubscription(options: { subscriptionId: string }): Promise<void>;
  openPushSetup(options: { url: string }): Promise<{ opened: boolean }>;
  addListener(event: 'backgroundSyncChanged', listener: () => void): Promise<PluginListenerHandle>;
}
const NativeBackgroundSync = registerPlugin<NativeBackgroundSyncPlugin>('NativeBackgroundSync');
export function supportsNativeBackgroundSync(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('NativeBackgroundSync');
}
/** Strict credential-free links, also used for material notifications outside the daily slots. */
export function parseBackgroundDeliveryLink(input: string): BackgroundDeliveryTarget | null {
  try {
    if (typeof input !== 'string' || input.length > 400) return null;
    const url = new URL(input);
    if (url.protocol !== 'flyview:' || url.username || url.password || url.port || url.hash || !['', '/'].includes(url.pathname)) return null;
    if (url.hostname === 'updates') return url.search ? null : { kind: 'updates' };
    if (url.hostname !== 'material' || Array.from(url.searchParams.keys()).length !== 1 || url.searchParams.getAll('id').length !== 1) return null;
    const id = url.searchParams.get('id') ?? '';
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/.test(id) ? { kind: 'material', id } : null;
  } catch { return null; }
}
export async function stageNativeBackgroundSync(state: NativeBackgroundState): Promise<void> {
  if (supportsNativeBackgroundSync()) await NativeBackgroundSync.stage(state);
}
export async function readNativeBackgroundInbox(): Promise<NativeBackgroundInbox> {
  if (!supportsNativeBackgroundSync()) return { materials: [], materialReceipts: [], activityReceipts: [], batchId: null };
  const result = await NativeBackgroundSync.readInbox();
  if (!result || !Array.isArray(result.materials) || !Array.isArray(result.materialReceipts) || !Array.isArray(result.activityReceipts)
    || (result.batchId !== null && !/^[a-f0-9-]{36}$/.test(result.batchId))) throw new Error('后台接收数据无效，本机记录已保留。');
  return result;
}
/** Acknowledge only after all receipts and materials are durably imported into IndexedDB. */
export async function ackNativeBackgroundInbox(batchId: string): Promise<void> {
  if (supportsNativeBackgroundSync()) await NativeBackgroundSync.ackInbox({ batchId });
}
export async function requestNativeBackgroundSync(): Promise<void> {
  if (supportsNativeBackgroundSync()) await NativeBackgroundSync.requestSync();
}
export async function registerNativePushSubscription(subscriptionId: string): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(subscriptionId)) throw new Error('通知订阅确认无效，请重新开启。');
  if (!supportsNativeBackgroundSync()) throw new Error('请使用支持后台同步的新版 Android 应用完成通知登记。');
  await NativeBackgroundSync.registerPushSubscription({ subscriptionId });
}
export async function listenNativeBackgroundSync(listener: () => void): Promise<PluginListenerHandle> {
  return supportsNativeBackgroundSync() ? NativeBackgroundSync.addListener('backgroundSyncChanged', listener) : { remove: async () => undefined };
}
export async function openNativePushSetup(url: string): Promise<{ opened: boolean }> {
  if (!supportsNativeBackgroundSync()) throw new Error('请在支持后台同步的新版 Android 应用中打开推送设置。');
  const target = new URL(url);
  if (url.length > 8192 || target.origin !== 'https://fly-view-personal.vercel.app' || target.pathname !== '/push.html'
    || target.username || target.password || target.search || !target.hash || target.hash === '#') throw new Error('推送设置链接无效。');
  return NativeBackgroundSync.openPushSetup({ url });
}
