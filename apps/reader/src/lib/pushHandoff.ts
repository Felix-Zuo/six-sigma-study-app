import { getSavedConnection } from './appUpdates';
import { getDailyReminderStatus, setDailyReminders } from './dailyReminders';
import { SERVICE_URL } from './personalSync';
import { registerNativePushSubscription } from './nativeBackgroundSync';

export async function completePushHandoff(ticket: string): Promise<string> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(ticket)) throw Error('通知设置链接已失效，请重新开启。');
  const connection = await getSavedConnection();
  if (!connection || connection.endpoint !== SERVICE_URL) throw Error('请先连接自己的个人空间。');
  const status = await getDailyReminderStatus();
  const reply = await fetch(SERVICE_URL + '/api/push', {
    method: 'POST', cache: 'no-store', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(20000),
    headers: {Authorization:'Bearer '+connection.token,'Content-Type':'application/json'},
    body: JSON.stringify({action:'complete',ticket,nativeDaily:{article:status.article,report:status.report,notificationsAllowed:status.notificationsAllowed}})
  });
  const confirmation = reply.ok ? await reply.json() : null;
  if (confirmation?.browserRegistered !== true || !/^[a-f0-9]{64}$/.test(confirmation.subscriptionId)) throw Error('还没有确认这台浏览器的订阅，原有提醒继续工作。');
  const current = await getSavedConnection();
  if (!current || current.endpoint !== connection.endpoint || current.token !== connection.token) throw Error('个人空间连接已改变，请重新开启通知。');
  if (status.supported && status.backgroundDelivery) {
    await registerNativePushSubscription(confirmation.subscriptionId);
    await setDailyReminders({article:status.article, report:status.report, updates:status.updates, materials:false});
  }
  return '云端通知已开启。手机仍会自动接收和保存材料。';
}
