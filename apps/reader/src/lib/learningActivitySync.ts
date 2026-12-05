import { getSavedConnection } from './appUpdates';
import { SERVICE_URL, subscribePersonalSyncStatus } from './personalSync';
import { acknowledgeLearningActivity, getActivityDeviceId, getLocalLearningActivity, learningActivityChangedEvent, listPendingLearningActivity, type LearningActivitySnapshot } from './learningActivity';

export const learningActivitySyncEvent='fly-view-learning-activity-sync';
export type LearningActivitySyncStatus={phase:'idle'|'syncing'|'synced'|'not-connected'|'offline'|'error';message:string;lastSyncedAt?:string};
let status:LearningActivitySyncStatus={phase:'idle',message:'学习统计尚未同步。'};
let inFlight:Promise<{uploaded:number;status:LearningActivitySyncStatus['phase']}>|undefined;
export const getLearningActivitySyncStatus=()=>({...status});
const publish=(next:LearningActivitySyncStatus)=>{status=next;window.dispatchEvent(new CustomEvent(learningActivitySyncEvent,{detail:getLearningActivitySyncStatus()}));};
export function subscribeLearningActivitySync(listener:(value:LearningActivitySyncStatus)=>void):()=>void{
  const handler=()=>listener(getLearningActivitySyncStatus());window.addEventListener(learningActivitySyncEvent,handler);return()=>window.removeEventListener(learningActivitySyncEvent,handler);
}
// A restored cloud space may request old, already-acknowledged days. Only the
// original device can provide its stored snapshot. Never reconstruct past activity.
let lastRecoveryCheck: { deviceId: string; token: string; next: number } | undefined;
async function recoverableSnapshots(token: string): Promise<LearningActivitySnapshot[]> {
  const deviceId = await getActivityDeviceId();
  if (!deviceId) return [];
  if (lastRecoveryCheck?.deviceId === deviceId && lastRecoveryCheck.token === token && Date.now() < lastRecoveryCheck.next) return [];
  lastRecoveryCheck = { deviceId, token, next: Date.now() + 300_000 };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(SERVICE_URL + '/api/learning-activity?recoverDevice=' + encodeURIComponent(deviceId), {
      headers: {Authorization: 'Bearer ' + token}, redirect: 'error', cache: 'no-store', signal: controller.signal
    });
    if (!response.ok) return [];
    const result = await response.json();
    if (!Array.isArray(result.days) || result.days.length > 31 || !result.days.every((day: unknown) => typeof day === 'string' && /^20\d\d-\d\d-\d\d$/.test(day))) return [];
    const days = await Promise.all((result.days as string[]).map(day => getLocalLearningActivity(day)));
    const found = days.filter((snapshot): snapshot is LearningActivitySnapshot => snapshot?.deviceId === deviceId && snapshot.revision > 0);
    if (!found.length) lastRecoveryCheck.next = Date.now() + 86_400_000;
    return found;
  } catch { return []; }
  finally { clearTimeout(timer); }
}

export function syncLearningActivity():Promise<{uploaded:number;status:LearningActivitySyncStatus['phase']}>{
  if(inFlight)return inFlight;
  inFlight=(async()=>{
    const connection=await getSavedConnection();
    if(!connection){publish({phase:'not-connected',message:'连接个人空间后才能同步学习统计；未收到数据不能视为没有学习。'});return {uploaded:0,status:'not-connected' as const};}
    if(connection.endpoint!==SERVICE_URL)throw new Error('学习统计只允许同步到FLY view个人空间。');
    if(navigator.onLine===false){publish({...status,phase:'offline',message:'学习统计保存在本机，联网后重试。'});return {uploaded:0,status:'offline' as const};}
    publish({...status,phase:'syncing',message:'正在同步学习统计…'});let uploaded=0;
    const pending = await listPendingLearningActivity();
    const replay = await recoverableSnapshots(connection.token);
    const freshDays = new Set(pending.map(snapshot => snapshot.day));
    for(const snapshot of [...pending, ...replay.filter(snapshot => !freshDays.has(snapshot.day))]){
      const saved=await getSavedConnection();if(!saved||saved.token!==connection.token)throw new Error('个人空间连接已改变，请重新同步学习统计。');
      const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),20000);
      try{
        const response=await fetch(`${SERVICE_URL}/api/learning-activity`,{method:'POST',redirect:'error',cache:'no-store',signal:controller.signal,headers:{Authorization:`Bearer ${connection.token}`,'Content-Type':'application/json'},body:JSON.stringify(snapshot)});
        if(!response.ok)throw new Error(response.status===401?'学习统计连接已失效，请重新连接个人空间。':`学习统计同步未完成（${response.status}），本机记录已保留。`);
        const result=await response.json();if(result.deviceId!==snapshot.deviceId||result.day!==snapshot.day||result.acceptedRevision!==snapshot.revision)throw new Error('学习统计确认信息不匹配，本机记录已保留。');
        await acknowledgeLearningActivity(snapshot.day,snapshot.revision);uploaded++;
      }finally{clearTimeout(timer);}
    }
    publish({phase:'synced',message:'学习统计已同步。日报将注明设备采集范围和截止时间。',lastSyncedAt:new Date().toISOString()});return {uploaded,status:'synced' as const};
  })().catch(error=>{publish({...status,phase:'error',message:error instanceof Error&&error.name!=='AbortError'?error.message:'学习统计同步超时，本机记录已保留。'});throw error;}).finally(()=>{inFlight=undefined;});
  return inFlight;
}
export function startLearningActivitySync():()=>void{
  let disposed=false;let timer:ReturnType<typeof setTimeout>|undefined;
  const run=()=>{if(!disposed)void syncLearningActivity().catch(()=>{/* Published status is visible to the settings subscriber. */});};
  const queue=()=>{if(!timer)timer=setTimeout(()=>{timer=undefined;run();},30000);};
  const visible=()=>{if(document.visibilityState==='visible')run();};
  window.addEventListener(learningActivityChangedEvent,queue);window.addEventListener('online',run);document.addEventListener('visibilitychange',visible);
  const unsubscribe=subscribePersonalSyncStatus(next=>{if(next.phase==='synced')run();});
  run();return()=>{disposed=true;if(timer)clearTimeout(timer);unsubscribe();window.removeEventListener(learningActivityChangedEvent,queue);window.removeEventListener('online',run);document.removeEventListener('visibilitychange',visible);};
}
