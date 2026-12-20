import {readFile} from 'node:fs/promises';
import {createWorkflowReadingHandler} from '../server/workflow-reading.mjs';
import {notifyMaterialCommitted} from '../server/web-push.mjs';
import assert from 'node:assert/strict';
import {createScheduleHandler,deliverQueued,dueAt,queueDay} from '../server/cloud-daily-jobs.mjs';
const date='2026-12-02', start=new Date(date+'T05:21:35+08:00');
const messages=[];const send=async(topic,body,options)=>messages.push({topic,body,...options});
const slots=await queueDay(date,start.getTime(),send);
assert.equal(slots.length,2);
for(const message of messages) {
  assert.equal(new Date(start.getTime()+message.delaySeconds*1000).getTime(),dueAt(date,message.body.kind));
  assert.equal(message.idempotencyKey,date+'-'+message.body.kind);
}
const env={FLY_VIEW_DAILY_TASKS:'enabled',CRON_SECRET:'test-cron',FLY_VIEW_SYNC_TOKEN:'synthetic-authorization-only'};
const clock=()=>start;
const probeStore={record:null,async createJson(path,value){this.record={path,value};},async readJson(path){return this.record?.path===path?this.record:null;}};
const storeFactory=()=>probeStore;
const handler=createScheduleHandler({env,clock,enqueue:send,prepare:async()=>({status:'ready',created:false}),storeFactory});
const endpoint='https://local.invalid/api/schedule-learning';
const req=(method,body)=>new Request(endpoint,{method,headers:{authorization:'Bearer test-cron'},...(body?{body:JSON.stringify(body)}:{})});
assert.equal((await handler(new Request(endpoint))).status,401);
assert.equal((await handler(req('GET'))).status,200);
assert.equal((await handler(req('POST',{action:'prepare',date:'2030-01-01'}))).status,400);
const {probe}=await (await handler(req('POST',{action:'verify'}))).json();
await deliverQueued({kind:'probe',id:probe},{clock,env,storeFactory});
const poll=await handler(new Request(endpoint+'?probe='+probe,{headers:{authorization:'Bearer test-cron'}}));
assert.equal((await poll.json()).received,true);
await assert.rejects(deliverQueued({kind:'article',date},{clock,env,storeFactory}),/Not due/);
console.log('PASS: authenticated cloud scheduling, both Shanghai delivery times, repeat handling, private queue acknowledgement and no early delivery.');

// Cancellation must survive stale invocations, pending messages and old clients.
const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
assert.ok(!config.crons?.some(job=>job.path==='/api/schedule-learning'));
const off={CRON_SECRET:env.CRON_SECRET};
const forbidden=()=>assert.fail('Cancelled task attempted generation, storage, queueing or push');
const stopped={env:off,clock,storeFactory:forbidden,enqueue:forbidden,prepare:forbidden,notify:forbidden};
const closed=createScheduleHandler(stopped);
assert.equal((await closed(new Request(endpoint))).status,401);
for(const request of [req('GET'),req('POST',{action:'prepare',date})]){
  assert.equal((await (await closed(request)).json()).status,'disabled');
}
const runner=createWorkflowReadingHandler({...stopped,authorize:()=>true});
assert.equal((await (await runner(new Request(endpoint+'?date='+date))).json()).status,'disabled');
for(const kind of ['article','report']){
  await deliverQueued({kind,date},stopped);
  const id='daily-'+(kind==='article'?'reading':'report')+'-'+date;
  const result=await notifyMaterialCommitted({id,revision:1,textEn:'fixture'},{...stopped,now:dueAt(date,kind)+1});
  assert.equal(result.sent,0);
}
console.log('PASS: no production cron, disabled preparation, queued deliveries and daily push.');
