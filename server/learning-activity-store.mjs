import * as blob from '@vercel/blob';
import { createBlobObjectStore } from './blob-material-store.mjs';
import { ApiError } from './personal-material.mjs';
import { activityDay,activityDeviceId,activityDigest,validateLearningActivity,summarizeLearningActivity } from './learning-activity-schema.mjs';
export function createLearningActivityStore({env=process.env,signal,sdk=blob}={}){
  const base=createBlobObjectStore({env,signal,sdk});
  return {...base,async listPaths(prefix){const paths=[];let cursor;
    for(let page=0;page<20;page++){const result=await sdk.list({...(env.BLOB_STORE_ID?{storeId:env.BLOB_STORE_ID}:{}),...(signal?{abortSignal:signal}:{}),prefix,limit:100,...(cursor?{cursor}:{})});
      paths.push(...result.blobs.map(item=>item.pathname));if(!result.hasMore)return paths;cursor=result.cursor;}
    throw new ApiError(503,'activity_listing_limit','学习统计分页过多，不能返回不完整日报。');
  }};
}
export function createLearningActivityRepository(store,clock=()=>new Date()){
  const pathFor=value=>`learning-activity/daily/${value.day}/${value.deviceId}.json`;
  async function updateDevice(snapshot){
    const pathname=`learning-activity/devices/${snapshot.deviceId}.json`;
    const next={deviceId:snapshot.deviceId,collectionStartedAt:snapshot.collectionStartedAt,lastObservedAt:snapshot.observedThroughAt};
    for(let attempt=0;attempt<4;attempt++){
      const current=await store.readJson(pathname);
      if(!current){const made=await store.createJson(pathname,next);if(made.created)return;continue;}
      if(current.value.collectionStartedAt!==next.collectionStartedAt)throw new ApiError(409,'activity_device_conflict','设备采集标识发生冲突，本机统计已保留。');
      if(current.value.lastObservedAt>=next.lastObservedAt)return;
      if((await store.replaceJson(pathname,next,current.etag)).replaced)return;
    }
    throw new ApiError(503,'activity_busy','设备统计正在更新，请稍后重试。');
  }
  return {
    async put(input){const snapshot=validateLearningActivity(input,clock());const digest=activityDigest(snapshot);const pathname=pathFor(snapshot);
      // Register the device first; an interrupted snapshot write remains visible as missing data.
      await updateDevice(snapshot);
      for(let attempt=0;attempt<5;attempt++){
        const current=await store.readJson(pathname);
        if(current){const prior=validateLearningActivity(current.value.snapshot,clock());
          if(prior.day!==snapshot.day||prior.deviceId!==snapshot.deviceId)throw new ApiError(503,'activity_corrupt','学习统计分区需要检查。');
          if(prior.revision===snapshot.revision&&activityDigest(prior)!==digest)throw new ApiError(409,'activity_conflict','同一设备统计版本内容不同，本机统计已保留。');
          if(prior.revision>=snapshot.revision)return {deviceId:snapshot.deviceId,day:snapshot.day,acceptedRevision:snapshot.revision,currentRevision:prior.revision,idempotent:true};
          if(snapshot.observedThroughAt<prior.observedThroughAt||['contactSeconds','visibleEnglishWordPositions','englishArticleCount','englishChapterCount'].some(key=>snapshot.reading[key]<prior.reading[key])||['word','phrase'].some(kind=>['again','fuzzy','remembered'].some(key=>snapshot.reviews[kind][key]<prior.reviews[kind][key])))throw new ApiError(409,'activity_regression','学习统计计数不能回退，请保留本机记录并检查设备。');
        }
        const envelope={snapshot,receivedAt:clock().toISOString()};
        const result=current?await store.replaceJson(pathname,envelope,current.etag):await store.createJson(pathname,envelope);
        if(result.replaced||result.created)return {deviceId:snapshot.deviceId,day:snapshot.day,acceptedRevision:snapshot.revision,currentRevision:snapshot.revision,idempotent:false};
      }
      throw new ApiError(503,'activity_busy','学习统计正在同步，请稍后重试。');
    },
    async get(day){activityDay(day);const [dailyPaths,devicePaths]=await Promise.all([store.listPaths(`learning-activity/daily/${day}/`),store.listPaths('learning-activity/devices/')]);
      const read=async paths=>{const result=[];for(let offset=0;offset<paths.length;offset+=8){const values=await Promise.all(paths.slice(offset,offset+8).map(path=>store.readJson(path)));if(values.some(value=>!value))throw new ApiError(503,'activity_incomplete','部分学习统计暂不可读，不能报告为零。');result.push(...values.map(item=>item.value));}return result;};
      const [daily,known]=await Promise.all([read(dailyPaths),read(devicePaths)]);
      const devices=daily.map(value=>({snapshot:validateLearningActivity(value.snapshot,clock()),receivedAt:value.receivedAt}));
      if(devices.some(item=>item.snapshot.day!==day))throw new ApiError(503,'activity_corrupt','学习统计日期分区不一致。');
      const knownDevices=known.map(value=>({deviceId:activityDeviceId(value.deviceId),collectionStartedAt:value.collectionStartedAt,lastObservedAt:value.lastObservedAt}));
      return summarizeLearningActivity(day,devices,knownDevices,clock());
    }
  };
}
