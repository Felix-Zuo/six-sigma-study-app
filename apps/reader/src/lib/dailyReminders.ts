import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export type DailyReminderTarget = { kind: "article" | "report"; date: string };
export type DailyReminderStatus = {
  supported: boolean;
  timezone: "Asia/Shanghai";
  article: boolean;
  report: boolean;
  materials?: boolean;
  updates?: boolean;
  backgroundDelivery?: boolean;
  notificationsAllowed: boolean;
  permission: "granted" | "denied" | "prompt" | "prompt-with-rationale";
  exactAllowed: boolean;
  nextArticleAt: number | null;
  nextReportAt: number | null;
};

interface NativeDailyRemindersPlugin {
  getStatus(): Promise<DailyReminderStatus>;
  configure(options: { article: boolean; report: boolean; materials?: boolean; updates?: boolean }): Promise<DailyReminderStatus>;
  requestNotificationPermission(): Promise<DailyReminderStatus>;
  openNotificationSettings(): Promise<DailyReminderStatus>;
  openExactAlarmSettings(): Promise<DailyReminderStatus>;
  addListener(event: "reminderStatusChanged", listener: (status: DailyReminderStatus) => void): Promise<PluginListenerHandle>;
}

const NativeDailyReminders = registerPlugin<NativeDailyRemindersPlugin>("NativeDailyReminders");

/** Use for both Capacitor App.appUrlOpen and App.getLaunchUrl(). No credentials travel in this URL. */
export function parseDailyReminderLink(value: string): DailyReminderTarget | null {
  try {
    if (typeof value !== "string" || value.length > 160) return null;
    const url = new URL(value);
    if (url.protocol !== "flyview:" || url.hostname !== "daily" || url.username || url.password || url.port || url.hash
      || (url.pathname !== "" && url.pathname !== "/")) return null;
    let valid = true;
    url.searchParams.forEach((_, key) => { if (key !== "kind" && key !== "date") valid = false; });
    if (!valid || url.searchParams.getAll("kind").length !== 1 || url.searchParams.getAll("date").length !== 1) return null;
    const kind = url.searchParams.get("kind");
    const date = url.searchParams.get("date") ?? "";
    if ((kind !== "article" && kind !== "report") || !/^20\d{2}-\d{2}-\d{2}$/.test(date)) return null;
    const parsed = new Date(`${date}T00:00:00.000Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
    return { kind, date };
  } catch { return null; }
}

export function supportsDailyReminders(): boolean {
  return Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("NativeDailyReminders");
}

const unavailableStatus: DailyReminderStatus = {
  supported: false, timezone: "Asia/Shanghai", article: false, report: false,
  notificationsAllowed: false, permission: "denied", exactAllowed: false,
  nextArticleAt: null, nextReportAt: null,
};

function requireNative(): void {
  if (!supportsDailyReminders()) throw new Error("此版本暂不支持手机定时提醒，请安装最新 Android 版。");
}

export async function getDailyReminderStatus(): Promise<DailyReminderStatus> {
  return supportsDailyReminders() ? NativeDailyReminders.getStatus() : { ...unavailableStatus };
}

export async function setDailyReminders(options: { article: boolean; report: boolean; materials?: boolean; updates?: boolean }): Promise<DailyReminderStatus> {
  requireNative();
  if (!options || typeof options.article !== "boolean" || typeof options.report !== "boolean") throw new Error("提醒开关格式无效。");
  return NativeDailyReminders.configure({ ...options });
}

export async function requestDailyNotificationPermission(): Promise<DailyReminderStatus> {
  requireNative(); return NativeDailyReminders.requestNotificationPermission();
}

export async function openDailyNotificationSettings(): Promise<DailyReminderStatus> {
  requireNative(); return NativeDailyReminders.openNotificationSettings();
}

export async function openDailyExactAlarmSettings(): Promise<DailyReminderStatus> {
  requireNative(); return NativeDailyReminders.openExactAlarmSettings();
}

export async function listenDailyReminderStatus(listener: (status: DailyReminderStatus) => void): Promise<PluginListenerHandle> {
  if (!supportsDailyReminders()) return { remove: async () => undefined };
  return NativeDailyReminders.addListener("reminderStatusChanged", listener);
}
