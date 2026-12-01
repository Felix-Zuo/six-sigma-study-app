import { createHash } from 'node:crypto';
import { ApiError } from './personal-material.mjs';
export const SHANGHAI_OFFSET=8*3600000;
export const shanghaiDay=(date=new Date())=>new Date(new Date(date).getTime()+SHANGHAI_OFFSET).toISOString().slice(0,10);
const invalid=()=>{throw new ApiError(400,'invalid_activity','学习统计格式无效；仅允许受限的汇总数据。');};
const object=(input,keys)=>{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!keys.includes(key)))invalid();return input;};
const integer=(value,max=1_000_000)=>{if(!Number.isSafeInteger(value)||value<0||value>max)invalid();return value;};
const exact=(value,expected)=>{if(value!==expected)invalid();return value;};
const date=(value)=>{if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)invalid();return value;};
export function activityDay(value){if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(`${value}T00:00:00Z`))||new Date(`${value}T00:00:00Z`).toISOString().slice(0,10)!==value)invalid();return value;}
export function activityDeviceId(value){if(typeof value!=='string'||!/^[-a-zA-Z0-9]{16,64}$/.test(value))invalid();return value;}
const outcomes=value=>{const input=object(value,['again','fuzzy','remembered']);return {again:integer(input.again),fuzzy:integer(input.fuzzy),remembered:integer(input.remembered)};};
export function validateLearningActivity(input,now=new Date()){
  const value=object(input,['schemaVersion','day','timeZone','deviceId','revision','collectionStartedAt','coverageStartAt','observedThroughAt','reading','reviews','vocabulary','focusTerms']);
  const day=activityDay(value.day),deviceId=activityDeviceId(value.deviceId),revision=integer(value.revision,Number.MAX_SAFE_INTEGER);if(revision<1)invalid();
  const collectionStartedAt=date(value.collectionStartedAt),coverageStartAt=date(value.coverageStartAt),observedThroughAt=date(value.observedThroughAt);
  if(collectionStartedAt>coverageStartAt||coverageStartAt>observedThroughAt||shanghaiDay(coverageStartAt)!==day||shanghaiDay(observedThroughAt)!==day||Date.parse(observedThroughAt)>now.getTime()+300000)invalid();
  const reading=object(value.reading,['contactSeconds','visibleEnglishWordPositions','englishArticleCount','englishChapterCount','method']);
  if(reading.englishArticleCount+reading.englishChapterCount>reading.visibleEnglishWordPositions)invalid();
  const reviews=object(value.reviews,['word','phrase','method']);
  let vocabulary=null;
  if(value.vocabulary!==null){const v=object(value.vocabulary,['observedAt','total','words','phrases','dueNow','dueWords','duePhrases','nextDueAt']);
    vocabulary={observedAt:date(v.observedAt),total:integer(v.total),words:integer(v.words),phrases:integer(v.phrases),dueNow:integer(v.dueNow),dueWords:integer(v.dueWords),duePhrases:integer(v.duePhrases),nextDueAt:v.nextDueAt===null?null:date(v.nextDueAt)};
    if(vocabulary.observedAt>observedThroughAt||vocabulary.observedAt<coverageStartAt||shanghaiDay(vocabulary.observedAt)!==day||vocabulary.total!==vocabulary.words+vocabulary.phrases||vocabulary.dueNow!==vocabulary.dueWords+vocabulary.duePhrases||vocabulary.dueWords>vocabulary.words||vocabulary.duePhrases>vocabulary.phrases||(vocabulary.nextDueAt&&vocabulary.nextDueAt<=vocabulary.observedAt))invalid();
  }
  if(!Array.isArray(value.focusTerms)||value.focusTerms.length>6)invalid();
  const focusTerms=value.focusTerms.map(item=>{const t=object(item,['term','kind','state','evidence','observedAt','dueAt']);
    if(typeof t.term!=='string'||t.term.length>80||t.term.split(' ').length>6||! /^[a-z]+(?:['-][a-z]+)*(?: [a-z]+(?:['-][a-z]+)*)*$/.test(t.term)||!['word','phrase'].includes(t.kind)||!['again','fuzzy','due'].includes(t.state)||t.evidence!==(t.state==='due'?'schedule':'fsrs-self-rating'))invalid();
    const observedAt=date(t.observedAt),dueAt=date(t.dueAt);if(observedAt>observedThroughAt||shanghaiDay(observedAt)!==day)invalid();
    return {term:t.term,kind:t.kind,state:t.state,evidence:t.evidence,observedAt,dueAt};});
  if(!vocabulary&&focusTerms.length)invalid();
  return {schemaVersion:exact(value.schemaVersion,1),day,timeZone:exact(value.timeZone,'Asia/Shanghai'),deviceId,revision,collectionStartedAt,coverageStartAt,observedThroughAt,
    reading:{contactSeconds:integer(reading.contactSeconds,86400),visibleEnglishWordPositions:integer(reading.visibleEnglishWordPositions),englishArticleCount:integer(reading.englishArticleCount),englishChapterCount:integer(reading.englishChapterCount),method:exact(reading.method,'foreground-visible-4s-v1')},
    reviews:{word:outcomes(reviews.word),phrase:outcomes(reviews.phrase),method:exact(reviews.method,'persisted-fsrs-self-rating-v1')},vocabulary,focusTerms};
}
export const activityDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Device totals are evidence, not a claim of complete personal learning coverage. */
export function summarizeLearningActivity(day,devices,knownDevices,now=new Date()){
  activityDay(day);const end=Date.parse(`${day}T23:59:59.999+08:00`),cutoff=Math.min(now.getTime(),end);
  const live=devices.map(({snapshot,receivedAt})=>({...snapshot,receivedAt,staleAtCutoff:Date.parse(snapshot.observedThroughAt)<cutoff-15*60000,vocabularyStaleAtCutoff:snapshot.vocabulary?Date.parse(snapshot.vocabulary.observedAt)<cutoff-15*60000:null}));
  const missingDevices=knownDevices.filter(item=>shanghaiDay(item.collectionStartedAt)<=day&&!live.some(record=>record.deviceId===item.deviceId));
  const add=(select)=>live.reduce((sum,item)=>sum+select(item),0);
  const totals=live.length?{readingContactSeconds:add(item=>item.reading.contactSeconds),visibleEnglishWordPositions:add(item=>item.reading.visibleEnglishWordPositions),englishArticleCount:add(item=>item.reading.englishArticleCount),englishChapterCount:add(item=>item.reading.englishChapterCount),
    reviews:{word:Object.fromEntries(['again','fuzzy','remembered'].map(key=>[key,add(item=>item.reviews.word[key])])),phrase:Object.fromEntries(['again','fuzzy','remembered'].map(key=>[key,add(item=>item.reviews.phrase[key])]))},
    dueAtLastObservation:live.some(item=>item.vocabulary)?add(item=>item.vocabulary?.dueNow??0):null}:null;
  return {schemaVersion:1,day,timeZone:'Asia/Shanghai',generatedAt:now.toISOString(),cutoffAt:new Date(cutoff).toISOString(),
    availability:live.length?'partial':'no-data',totals,devices:live,missingDevices,
    coverage:{complete:false,deviceCount:live.length,knownDeviceCount:knownDevices.length,staleDeviceCount:live.filter(item=>item.staleAtCutoff).length,
      explanation:'仅覆盖已启用采集且成功同步的设备与时段。未收集、未同步、采集前或截止后的活动未知；零计数不等于没有学习。'},
    definitions:{reading:'前台可见至少4秒的英文原文词位，按日与设备去重；不是独立词汇量、读完量或理解量。至少有一处达标词位才计接触的个人文章/教材章节数，未上传文章标识。接触秒数在90秒无交互后停止；多设备可重叠。',
      reviews:'采集启用后成功保存的FSRS自评次数，非不同词条数；记得/模糊/忘记为自评，不是客观正确率；不含不写入FSRS的巩固轮。',
      due:'各设备最后词本快照的到期条目数，跨教材同词及多设备可能重复；不是日报生成时重新计算的剩余任务。',focusTerms:'每台设备最多6个英文词头/短语候选，附自评或到期证据；不是完整词本。'}};
}
