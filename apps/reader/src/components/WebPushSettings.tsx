import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Bell, ExternalLink } from 'lucide-react';
import { getSavedConnection } from '../lib/appUpdates';
import { SERVICE_URL } from '../lib/personalSync';
import { openNativePushSetup } from '../lib/nativeBackgroundSync';

async function pushRequest(action?: 'ticket') {
  const connection = await getSavedConnection();
  if (!connection || connection.endpoint !== SERVICE_URL) throw new Error('先连接个人空间，再开启云端通知。');
  const response = await fetch(`${SERVICE_URL}/api/push`, {
    method: action ? 'POST' : 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${connection.token}`, ...(action ? { 'Content-Type': 'application/json' } : {}) },
    ...(action ? { body: JSON.stringify({ action, source: Capacitor.getPlatform() === 'android' ? 'android' : 'browser' }) } : {})
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || '通知服务暂时不可用，请稍后再试。');
  return result;
}

export function WebPushSettings() {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  async function refresh() {
    try {
      const result = await pushRequest();
      setMessage(result.activeSubscriptions ? `个人空间已登记 ${result.activeSubscriptions} 个浏览器接收通知。` : '尚未登记接收云端通知的浏览器。');
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : '暂时无法确认通知状态。'); }
  }
  useEffect(() => { void refresh(); }, []);
  async function open() {
    setBusy(true); setError('');
    try {
      const result = await pushRequest('ticket');
      const url = new URL(result.setupUrl);
      if (url.origin !== SERVICE_URL || url.pathname !== '/push.html' || url.search || !/^#ticket=[A-Za-z0-9_-]{43}$/.test(url.hash)) throw new Error('通知设置地址无效，请稍后再试。');
      if (Capacitor.getPlatform() === 'android') {
        await openNativePushSetup(url.href);
        setMessage('已打开系统浏览器。请在那里点“允许云端通知”完成一次授权。');
      } else window.location.assign(url.href);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '未能打开通知设置。'); }
    finally { setBusy(false); }
  }
  return <section className="fv-settings-card" aria-labelledby="web-push-heading">
    <h2 id="web-push-heading"><Bell size={18} aria-hidden="true"/> 云端内容通知</h2>
    <p>新内容到达时，由浏览器的系统通知提醒你。Android 只需用系统浏览器授权一次，点通知后可直接打开 FLY view。</p>
    <p>通知只提示有新内容，不展示正文。送达时间仍受网络、浏览器和系统通知权限影响。</p>
    <p>在浏览器授权后，请点“回应用完成切换”，避免与本机的材料到达提醒重复。晨读、日报和版本提醒仍保留各自开关。</p>
    <button type="button" className="fv-primary" disabled={busy} onClick={() => void open()}>{busy ? '正在准备…' : '开启或管理云端通知'}<ExternalLink size={17}/></button>
    <button type="button" className="fv-text-button" disabled={busy} onClick={() => void refresh()}>检查登记状态</button>
    {message && <p role="status" className="fv-status">{message}</p>}
    {error && <p role="alert" className="fv-error">{error}</p>}
  </section>;
}
