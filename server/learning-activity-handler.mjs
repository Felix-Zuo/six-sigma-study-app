import {authenticate,responseHeaders,readJsonRequest,jsonResponse,errorResponse} from './personal-http.mjs';
import {ApiError} from './personal-material.mjs';
import {createLearningActivityStore,createLearningActivityRepository} from './learning-activity-store.mjs';
import {shanghaiDay} from './learning-activity-schema.mjs';
export function createLearningActivityHandler({env=process.env,storeFactory=createLearningActivityStore,clock=()=>new Date()}={}){
  return async request=>{let headers=new Headers();try{
    headers=responseHeaders(request,env);if(request.method==='OPTIONS')return new Response(null,{status:204,headers});authenticate(request,env);
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(25000)]);const repository=createLearningActivityRepository(storeFactory({env,signal}),clock);
    if(request.method==='GET')return jsonResponse(await repository.get(new URL(request.url).searchParams.get('date')||shanghaiDay(clock())),200,headers);
    if(request.method==='POST'){const body=await readJsonRequest(request);if(Buffer.byteLength(JSON.stringify(body))>32000)throw new ApiError(413,'activity_too_large','学习统计超过汇总限制。');return jsonResponse(await repository.put(body),200,headers);}
    throw new ApiError(405,'method_not_allowed','不支持此统计操作。');
  }catch(error){return errorResponse(error,headers);}};
}
