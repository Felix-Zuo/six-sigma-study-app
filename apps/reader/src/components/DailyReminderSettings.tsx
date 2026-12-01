import { useEffect, useRef, useState } from "react";
import { Bell, Clock3 } from "lucide-react";
import {
  getDailyReminderStatus, listenDailyReminderStatus, openDailyExactAlarmSettings,
  openDailyNotificationSettings, requestDailyNotificationPermission, setDailyReminders,
  type DailyReminderStatus,
} from "../lib/dailyReminders";
import "./DailyReminderSettings.css";

export function DailyReminderSettings() {
  const [status, setStatus] = useState<DailyReminderStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(false);
  const acting = useRef(false);

  useEffect(() => {
    alive.current = true;
    let disposed = false;
    let remove: (() => Promise<void>) | undefined;
    void getDailyReminderStatus().then(value => { if (!disposed) setStatus(value); })
      .catch(() => { if (!disposed) setError("暂时无法读取提醒设置，请重试。"); });
    void listenDailyReminderStatus(value => { if (!disposed) setStatus(value); })
      .then(handle => { if (disposed) void handle.remove(); else remove = () => handle.remove(); })
      .catch(() => { /* Manual refresh remains available if an older shell cannot emit events. */ });
    return () => { disposed = true; alive.current = false; if (remove) void remove(); };
  }, []);

  async function run(action: () => Promise<DailyReminderStatus>) {
    if (acting.current) return;
    acting.current = true; setBusy(true); setError("");
    try { const next = await action(); if (alive.current) setStatus(next); }
    catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : "设置未完成，请重试。"); }
    finally { acting.current = false; if (alive.current) setBusy(false); }
  }

  async function toggle(kind: "article" | "report" | "materials" | "updates", enabled: boolean) {
    if (!status) return;
    await run(async () => {
      const saved = await setDailyReminders({ article: status.article, report: status.report, materials: status.materials ?? true, updates: status.updates ?? true, [kind]: enabled });
      if (alive.current) setStatus(saved);
      // The switch is an explicit user action. Never prompt merely because the app opened.
      if (enabled && !saved.notificationsAllowed && saved.permission.startsWith("prompt")) {
        return requestDailyNotificationPermission();
      }
      return saved;
    });
  }

  const enabled = Boolean(status?.article || status?.report || status?.materials || status?.updates);
  return <section className="daily-reminder-settings" aria-labelledby="daily-reminder-title">
    <div className="daily-reminder-heading"><Bell size={19}/><div><h3 id="daily-reminder-title">自动送达与通知</h3><p>北京时间 · Asia/Shanghai</p></div></div>
    {status?.supported ? <>
      <label className="daily-reminder-row"><span><strong>07:30 · 每日文章</strong><small>{status.backgroundDelivery ? "到点联网检查，保存成功后通知" : "到点提醒，点击后查看当天文章"}</small></span><input type="checkbox" role="switch" checked={status.article} disabled={busy} onChange={event => void toggle("article", event.target.checked)} aria-label="07:30 每日文章提醒"/></label>
      <label className="daily-reminder-row"><span><strong>16:30 · 学习日报</strong><small>{status.backgroundDelivery ? "到点生成阶段日报，迟到记录自动补齐" : "到点提醒，点击后查看当天日报"}</small></span><input type="checkbox" role="switch" checked={status.report} disabled={busy} onChange={event => void toggle("report", event.target.checked)} aria-label="16:30 学习日报提醒"/></label>
      {status.backgroundDelivery && <>
        <label className="daily-reminder-row"><span><strong>新学习材料</strong><small>后台接收私人材料，点击通知直接阅读</small></span><input type="checkbox" role="switch" checked={status.materials ?? true} disabled={busy} onChange={event => void toggle("materials", event.target.checked)} aria-label="新学习材料通知"/></label>
        <label className="daily-reminder-row"><span><strong>应用新版本</strong><small>发现更新后通知，安装仍由你确认</small></span><input type="checkbox" role="switch" checked={status.updates ?? true} disabled={busy} onChange={event => void toggle("updates", event.target.checked)} aria-label="应用新版本通知"/></label>
      </>}
      {enabled && !status.notificationsAllowed && <div className="daily-reminder-notice"><p>自动同步继续运行；系统通知未允许时不会弹出送达通知。</p><button type="button" disabled={busy} onClick={() => void run(status.permission.startsWith("prompt") ? requestDailyNotificationPermission : openDailyNotificationSettings)}>{status.permission.startsWith("prompt") ? "允许通知" : "打开通知设置"}</button></div>}
      {enabled && status.notificationsAllowed && <div className="daily-reminder-notice"><p><Clock3 size={14}/>{status.exactAllowed ? "已允许到点唤醒检查，联网仍可能受省电影响" : "系统可能延后到点检查；联网成功后才通知"}</p>{!status.exactAllowed && <button type="button" disabled={busy} onClick={() => void run(openDailyExactAlarmSettings)}>允许到点检查</button>}</div>}
      <p className="daily-reminder-help">{status.backgroundDelivery ? "手机自动上传待发记录并接收材料，通常每 15 分钟检查，也会在晨读、日报时间检查。取回内容并保存后才通知，可离线打开。" : "此安装版仅支持本地到点提醒。安装新版后可在后台接收内容和上传记录。"}</p>
      {status.backgroundDelivery && <p className="daily-reminder-help">日报会注明已同步记录和未知范围，没有收到记录不代表没有学习。同一天的日报只提醒一次，后续更新静默保存。</p>}
      <p className="daily-reminder-help">重启、升级后保留安排。系统省电、断网或强行停止可能延迟，重新打开后恢复。请允许后台运行；关闭通知不影响自动同步。</p>
      <button className="daily-reminder-refresh" type="button" disabled={busy} onClick={() => void run(getDailyReminderStatus)}>刷新权限状态</button>
    </> : status ? <p className="daily-reminder-help">后台自动送达需要新版 Android 安装版。浏览器在页面打开时自动同步；关闭页面后不保证继续运行。</p> : <p className="daily-reminder-help">正在读取提醒设置…</p>}
    {error && <div role="alert" className="daily-reminder-error">{error}<button type="button" disabled={busy} onClick={() => void run(getDailyReminderStatus)}>重试</button></div>}
  </section>;
}
