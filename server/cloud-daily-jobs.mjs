import { dailyTasksEnabled } from './daily-delivery.mjs';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { send } from '@vercel/queue';
import { activityDay, shanghaiDay } from './learning-activity-schema.mjs';
import { createPersonalObjectStore } from './personal-object-store.mjs';
import { createPersonalRepository } from './personal-repository.mjs';
import { createDailyReportHandler } from './daily-report-on-demand.mjs';
import { notifyMaterialCommitted } from './web-push.mjs';
import { takeEditorialReading } from './editorial-reading.mjs';
import { ensureCloudReading } from './cloud-reading.mjs';

const topic = 'fly-learning-delivery';
const probeId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
const probePath = id => `delivery-health/probes/${id}.json`;
const digest = value => createHash('sha256').update(value).digest();
const response = (data, status = 200) => Response.json(data, {status,headers:{'Cache-Control':'private, no-store'}});
const dayAfter = date => new Date(Date.parse(date+'T00:00:00Z') + 86400000).toISOString().slice(0,10);
export const dueAt = (date, kind) => Date.parse(`${date}T${kind === 'article' ? '07:30' : '16:30'}:00+08:00`);

export async function queueDay(date, now, enqueue = send) {
  return Promise.all(['article','report'].map(async kind => {
    const delaySeconds = Math.max(0, Math.ceil((dueAt(date,kind)-now)/1000));
    await enqueue(topic, {kind,date}, {delaySeconds,retentionSeconds:86400,idempotencyKey:`${date}-${kind}`});
    return {kind,date,delaySeconds};
  }));
}

/** Platform Cron starts early. The private queue holds each item until its Shanghai slot. */
export function createScheduleHandler({env=process.env, clock=()=>new Date(), enqueue=send, prepare=ensureCloudReading, storeFactory=createPersonalObjectStore}={}) {
  return async request => {
    if (!env.CRON_SECRET || !timingSafeEqual(digest(request.headers.get('authorization')||''),digest('Bearer '+env.CRON_SECRET))) return response({error:'unauthorized'},401);
    if (!dailyTasksEnabled(env)) return response({status:'disabled'});
    const now=clock(), date=shanghaiDay(now), url=new URL(request.url);
    try {
      if(request.method==='GET' && url.searchParams.has('probe')) {
        const id=url.searchParams.get('probe');
        if(!probeId(id)) return response({error:'invalid_probe'},400);
        const stored=await storeFactory({env}).readJson(probePath(id));
        return response({received:Boolean(stored),at:stored?.value?.at??null});
      }
      if(request.method==='POST') {
        const body=await request.json();
        if(body.action==='verify') {
          const id=randomUUID();
          await enqueue(topic,{kind:'probe',id},{delaySeconds:4,retentionSeconds:600,idempotencyKey:id});
          return response({probe:id},202);
        }
        if(body.action==='prepare' && [date,dayAfter(date)].includes(body.date)) {
          const result=await prepare({date:body.date,env,request});
          return response({status:result.status,created:result.created,code:result.code??null});
        }
        return response({error:'invalid_action'},400);
      }
      if(request.method!=='GET')return response({error:'method_not_allowed'},405);
      const slots=await queueDay(date,now.getTime(),enqueue);
      const article=await prepare({date,env,request});
      return response({date,slots,article:article.status,code:article.code??null});
    } catch { return response({error:'schedule_unavailable'},503); }
  };
}

export async function deliverQueued(item,{request,env=process.env,clock=()=>new Date(),storeFactory=createPersonalObjectStore,notify=notifyMaterialCommitted,prepare=ensureCloudReading,report=createDailyReportHandler({env})}={}) {
  // Acknowledge previously queued deliveries without generating or notifying.
  if (!dailyTasksEnabled(env)) return;
  const now=clock();
  if(item?.kind==='probe' && probeId(item.id)) {
    await storeFactory({env}).createJson(probePath(item.id),{at:now.toISOString()});
    return;
  }
  if(!['article','report'].includes(item?.kind)) throw Error('Unknown delivery kind');
  const date=activityDay(item.date);
  if(date<shanghaiDay(now)) return;
  if(now.getTime()<dueAt(date,item.kind)) throw Error('Not due');
  const store=storeFactory({env});
  const articles=createPersonalRepository(store);
  const id=`daily-${item.kind==='article'?'reading':'report'}-${date}`;
  let material=await articles.get(id);
  if(!material){
    if(item.kind==='article') {
      // Both early generation windows have passed. A reviewed reserve can meet the due time if they failed.
      const ready=await takeEditorialReading({date,now,store,articles});
      if(!ready) await prepare({date,env,request});
    }
    else {
      const generated=await report(new Request('https://fly-view-personal.vercel.app/api/daily-report',{
        method:'POST',headers:{authorization:'Bearer '+env.FLY_VIEW_SYNC_TOKEN,'content-type':'application/json'},body:JSON.stringify({date})
      }));
      if(!generated.ok) throw Error('Report unavailable');
    }
    material=await articles.get(id);
  }
  if(!material) throw Error('Content pending');
  if(material.deletedAt) return;
  const delivery=await notify(material,{env,now:now.getTime()});
  if(delivery.failed) throw Error('Notification pending');
}
