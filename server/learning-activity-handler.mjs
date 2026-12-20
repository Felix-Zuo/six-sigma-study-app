import { dailyTasksEnabled } from './daily-delivery.mjs';
import {authenticate,responseHeaders,readJsonRequest,jsonResponse,errorResponse} from './personal-http.mjs';
import {ApiError} from './personal-material.mjs';
import {createLearningActivityStore,createLearningActivityRepository} from './learning-activity-store.mjs';
import {shanghaiDay,activityDeviceId} from './learning-activity-schema.mjs';
import {createPersonalObjectStore} from './personal-object-store.mjs';
import {ensureDailyReport} from './daily-report-on-demand.mjs';
import {notifyMaterialCommitted} from './web-push.mjs';
export function createLearningActivityHandler({env=process.env,storeFactory=createLearningActivityStore,clock=()=>new Date(),
  materialStoreFactory=createPersonalObjectStore,refreshReport=ensureDailyReport,notify=notifyMaterialCommitted}={}){
  return async request=>{let headers=new Headers();try{
    headers=responseHeaders(request,env);if(request.method==='OPTIONS')return new Response(null,{status:204,headers});authenticate(request,env);
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(25000)]);const store=storeFactory({env,signal});
    const repository=createLearningActivityRepository(store,clock);
    if(request.method==='GET' && new URL(request.url).searchParams.has('recoverDevice')){
      const device=activityDeviceId(new URL(request.url).searchParams.get('recoverDevice'));
      return jsonResponse({days: store.missingActivityDays ? await store.missingActivityDays(device) : []},200,headers);
    }
    if(request.method==='GET')return jsonResponse(await repository.get(new URL(request.url).searchParams.get('date')||shanghaiDay(clock())),200,headers);
    if(request.method==='POST'){
      const body=await readJsonRequest(request);
      if(Buffer.byteLength(JSON.stringify(body))>32000)throw new ApiError(413,'activity_too_large','学习统计超过汇总限制。');
      const accepted=await repository.put(body),now=clock();
      if(dailyTasksEnabled(env)&&accepted.day===shanghaiDay(now)&&now.getTime()>=Date.parse(`${accepted.day}T16:30:00+08:00`)){
        try{
          // Also run for an idempotent retry: a prior receipt may have survived
          // while the report update failed. The saved statistics remain primary.
          const report=await refreshReport({date:accepted.day,now,env,
            signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),
            storeFactory:materialStoreFactory,activityStoreFactory:storeFactory});
          if(report.created)await notify(report.material,{env,storeFactory:materialStoreFactory,now:now.getTime()});
        }catch{ /* The next authenticated heartbeat retries; never reject saved statistics. */ }
      }
      return jsonResponse(accepted,200,headers);
    }
    throw new ApiError(405,'method_not_allowed','不支持此统计操作。');
  }catch(error){return errorResponse(error,headers);}};
}
