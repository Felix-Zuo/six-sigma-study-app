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

  async function toggle(kind: "article" | "report", enabled: boolean) {
    if (!status) return;
    await run(async () => {
      const saved = await setDailyReminders({ article: status.article, report: status.report, [kind]: enabled });
      if (alive.current) setStatus(saved);
      // The switch is an explicit user action. Never prompt merely because the app opened.
      if (enabled && !saved.notificationsAllowed && saved.permission.startsWith("prompt")) {
        return requestDailyNotificationPermission();
      }
      return saved;
    });
  }

  const enabled = Boolean(status?.article || status?.report);
  return <section className="daily-reminder-settings" aria-labelledby="daily-reminder-title">
    <div className="daily-reminder-heading"><Bell size={19}/><div><h3 id="daily-reminder-title">每日提醒</h3><p>北京时间 · Asia/Shanghai</p></div></div>
    {status?.supported ? <>
      <label className="daily-reminder-row"><span><strong>07:30 · 每日文章</strong><small>打开当天文章，继续阅读</small></span><input type="checkbox" role="switch" checked={status.article} disabled={busy} onChange={event => void toggle("article", event.target.checked)} aria-label="07:30 每日文章提醒"/></label>
      <label className="daily-reminder-row"><span><strong>16:30 · 学习日报</strong><small>查看当天日报与学习建议</small></span><input type="checkbox" role="switch" checked={status.report} disabled={busy} onChange={event => void toggle("report", event.target.checked)} aria-label="16:30 学习日报提醒"/></label>
      {enabled && !status.notificationsAllowed && <div className="daily-reminder-notice"><p>开关已保存，但系统通知尚未允许，暂时不会提醒。</p><button type="button" disabled={busy} onClick={() => void run(status.permission.startsWith("prompt") ? requestDailyNotificationPermission : openDailyNotificationSettings)}>{status.permission.startsWith("prompt") ? "允许通知" : "打开通知设置"}</button></div>}
      {enabled && status.notificationsAllowed && <div className="daily-reminder-notice"><p><Clock3 size={14}/>{status.exactAllowed ? "精确提醒权限已开启" : "当前为普通提醒，系统可能延后送达"}</p>{!status.exactAllowed && <button type="button" disabled={busy} onClick={() => void run(openDailyExactAlarmSettings)}>允许准点提醒</button>}</div>}
      <p className="daily-reminder-help">这是手机本地提醒，不代表内容已生成或云端已送达。点击后联网同步；未送达时显示等待状态。</p>
      <p className="daily-reminder-help">重启、升级后保留开关。请允许飞阅后台运行；强行停止、关机或系统省电限制可能影响提醒，重新打开 App 后会恢复后续安排。</p>
      <button className="daily-reminder-refresh" type="button" disabled={busy} onClick={() => void run(getDailyReminderStatus)}>刷新权限状态</button>
    </> : status ? <p className="daily-reminder-help">定时提醒需要支持此功能的 Android 安装版。浏览器和旧版 App 不会在后台发出这两次提醒。</p> : <p className="daily-reminder-help">正在读取提醒设置…</p>}
    {error && <div role="alert" className="daily-reminder-error">{error}<button type="button" disabled={busy} onClick={() => void run(getDailyReminderStatus)}>重试</button></div>}
  </section>;
}
