import type { SavedTerm } from './vocabStore';

export const learningActivityChangedEvent = 'fly-view-learning-activity-changed';
export const learningActivityDatabaseName = 'fly-view-learning-activity';
export const learningActivityTimeZone = 'Asia/Shanghai';
export type FocusTerm = { term: string; kind: 'word'|'phrase'; state: 'again'|'fuzzy'|'due'; evidence: 'fsrs-self-rating'|'schedule'; observedAt: string; dueAt: string };
type Outcomes = { again: number; fuzzy: number; remembered: number };
export type LearningActivitySnapshot = {
  schemaVersion: 1; day: string; timeZone: 'Asia/Shanghai'; deviceId: string; revision: number;
  collectionStartedAt: string; coverageStartAt: string; observedThroughAt: string;
  reading: { contactSeconds: number; visibleEnglishWordPositions: number; englishArticleCount:number; englishChapterCount:number; method: 'foreground-visible-4s-v1' };
  reviews: { word: Outcomes; phrase: Outcomes; method: 'persisted-fsrs-self-rating-v1' };
  vocabulary: null | { observedAt: string; total: number; words: number; phrases: number; dueNow: number; dueWords: number; duePhrases: number; nextDueAt: string|null };
  focusTerms: FocusTerm[];
};
type Identity = { key: 'identity'; deviceId: string; startedAt: string };
type DayRecord = { day: string; snapshot: LearningActivitySnapshot; syncedRevision: number; wordKeys: string[]; reviewKeys: string[]; contactSecondKeys:number[] };
let database: Promise<IDBDatabase>|undefined;

export function shanghaiDay(value: Date|string = new Date()): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('学习记录日期无效。');
  return new Date(date.getTime()+8*60*60*1000).toISOString().slice(0,10);
}
function openDatabase(): Promise<IDBDatabase> {
  if (!database) database = new Promise((resolve,reject)=>{
    const request = indexedDB.open(learningActivityDatabaseName,1);
    request.onupgradeneeded=()=>{request.result.createObjectStore('meta',{keyPath:'key'});request.result.createObjectStore('days',{keyPath:'day'});};
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();database=undefined;};resolve(db);};
    request.onerror=()=>{database=undefined;reject(new Error('学习统计无法保存到本机。'));};
    request.onblocked=()=>{database=undefined;reject(new Error('请关闭其他FLY view窗口后重试学习统计。'));};
  });
  return database;
}
const requestValue=<T>(request:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
async function transaction<T>(mode:IDBTransactionMode,work:(tx:IDBTransaction)=>Promise<T>):Promise<T>{
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{const tx=db.transaction(['meta','days'],mode);let result:T;let error:unknown;
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error??new Error('学习统计保存失败，未确认的数据不会上传。'));tx.onerror=()=>{error=tx.error;};
    void work(tx).then(value=>{result=value;}).catch(reason=>{error=reason;try{tx.abort();}catch{reject(reason);}});
  });
}
const outcomes=():Outcomes=>({again:0,fuzzy:0,remembered:0});
function newDay(identity:Identity,at:string):DayRecord {
  const day=shanghaiDay(at);
  return {day,syncedRevision:0,wordKeys:[],reviewKeys:[],contactSecondKeys:[],snapshot:{schemaVersion:1,day,timeZone:learningActivityTimeZone,deviceId:identity.deviceId,revision:0,
    collectionStartedAt:identity.startedAt,coverageStartAt:at,observedThroughAt:at,
    reading:{contactSeconds:0,visibleEnglishWordPositions:0,englishArticleCount:0,englishChapterCount:0,method:'foreground-visible-4s-v1'},reviews:{word:outcomes(),phrase:outcomes(),method:'persisted-fsrs-self-rating-v1'},vocabulary:null,focusTerms:[]}};
}
async function updateDay(now:Date,change:(record:DayRecord,identity:Identity)=>void):Promise<LearningActivitySnapshot>{
  const at=now.toISOString();const day=shanghaiDay(now);
  const result=await transaction('readwrite',async tx=>{
    const meta=tx.objectStore('meta');let identity=await requestValue<Identity|undefined>(meta.get('identity'));
    if(!identity){identity={key:'identity',deviceId:crypto.randomUUID(),startedAt:at};meta.put(identity);}
    const days=tx.objectStore('days');const record=await requestValue<DayRecord|undefined>(days.get(day))??newDay(identity,at);
    change(record,identity);record.snapshot.revision++;record.snapshot.observedThroughAt=[record.snapshot.observedThroughAt,at].sort().at(-1)!;
    days.put(record);return record.snapshot;
  });
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(learningActivityChangedEvent));
  return result;
}
export function reportLearningActivityError():void {
  window.dispatchEvent(new CustomEvent('fly-view-storage-error',{detail:{message:'学习统计暂未保存或同步，日报会标记数据不完整。原有阅读与复习可继续。'}}));
}
export async function recordReadingContact(wordKeys:string[],seconds:number,now=new Date()):Promise<void>{
  if(!Number.isFinite(seconds)||seconds<=0||seconds>15)throw new Error('阅读接触时间无效。');
  // Source position identifiers stay local. No source text, book title, or token is uploaded.
  await updateDay(now,record=>{const seen=new Set(record.wordKeys);wordKeys.forEach(key=>{if(typeof key==='string'&&key.length<=500)seen.add(key);});
    record.wordKeys=[...seen];record.snapshot.reading.visibleEnglishWordPositions=seen.size;
    const articles=new Set<string>(),chapters=new Set<string>();
    for(const key of seen){try{const parts=JSON.parse(key);if(!Array.isArray(parts)||typeof parts[0]!=='string')continue;if(parts[0].startsWith('personal-'))articles.add(parts[0]);else if(typeof parts[2]==='string')chapters.add(JSON.stringify([parts[0],parts[2]]));}catch{/* Old local position keys have no verifiable source count. */}}
    record.snapshot.reading.englishArticleCount=articles.size;record.snapshot.reading.englishChapterCount=chapters.size;
    const contacts=new Set(record.contactSecondKeys??[]);const end=Math.floor(now.getTime()/1000);
    for(let second=end-Math.floor(seconds)+1;second<=end;second++)if(shanghaiDay(new Date(second*1000))===record.day)contacts.add(second);
    record.contactSecondKeys=[...contacts];record.snapshot.reading.contactSeconds=Math.max(record.snapshot.reading.contactSeconds,contacts.size);
  });
}
function safeFocusTerm(term:SavedTerm):string|null {
  const text=term.term.trim().toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ');
  return text.length<=80&&text.split(' ').length<=6&&/^[a-z]+(?:['-][a-z]+)*(?: [a-z]+(?:['-][a-z]+)*)*$/.test(text)?text:null;
}
/** Reuse only successfully persisted FSRS events. Never infer a rating from visits or daily goals. */
export async function captureLearningVocabulary(terms:SavedTerm[],now=new Date(),readable=true):Promise<void>{
  const at=now.toISOString();const day=shanghaiDay(now);
  await updateDay(now,(record,identity)=>{
    if(!readable){record.snapshot.vocabulary=null;record.snapshot.focusTerms=[];return;}
    const seen=new Set(record.reviewKeys);const candidates:FocusTerm[]=[];
    let words=0,phrases=0,dueWords=0,duePhrases=0;const future:string[]=[];
    for(const term of terms){
      const kind=term.entryKind==='phrase'?'phrase':'word';if(kind==='word')words++;else phrases++;
      const due=Date.parse(term.nextReviewAt);const validDue=Number.isFinite(due);
      if(validDue&&due<=now.getTime()){if(kind==='word')dueWords++;else duePhrases++;}else if(validDue)future.push(new Date(due).toISOString());
      let last: {outcome:'again'|'fuzzy'|'remembered';reviewedAt:string}|undefined;
      for(const event of term.reviewHistory??[]){
        const time=Date.parse(event.reviewedAt);
        if(!Number.isFinite(time)||time>now.getTime()||!['again','fuzzy','remembered'].includes(event.outcome))continue;
        if(!last||time>Date.parse(last.reviewedAt))last=event;
        if(time<Date.parse(identity.startedAt)||shanghaiDay(event.reviewedAt)!==day)continue;
        const key=JSON.stringify([term.id,event.reviewedAt,event.outcome,event.scheduledAt]);
        if(!seen.has(key)){seen.add(key);record.snapshot.reviews[kind][event.outcome]++;}
      }
      const clean=safeFocusTerm(term);
      if(clean&&validDue){
        if(last&&shanghaiDay(last.reviewedAt)===day&&(last.outcome==='again'||last.outcome==='fuzzy'))candidates.push({term:clean,kind,state:last.outcome,evidence:'fsrs-self-rating',observedAt:last.reviewedAt,dueAt:new Date(due).toISOString()});
        else if(due<=now.getTime())candidates.push({term:clean,kind,state:'due',evidence:'schedule',observedAt:at,dueAt:new Date(due).toISOString()});
      }
    }
    record.reviewKeys=[...seen];record.snapshot.vocabulary={observedAt:at,total:terms.length,words,phrases,dueNow:dueWords+duePhrases,dueWords,duePhrases,nextDueAt:future.sort()[0]??null};
    const priority={again:0,fuzzy:1,due:2};const unique=new Set<string>();
    record.snapshot.focusTerms=candidates.sort((a,b)=>priority[a.state]-priority[b.state]||a.dueAt.localeCompare(b.dueAt)).filter(item=>{if(unique.has(item.term))return false;unique.add(item.term);return true;}).slice(0,6);
  });
}
/** Initial/corrupt legacy storage is not a verified empty vocabulary. */
export function vocabularyStorageReadable():boolean {
  try {const raw=localStorage.getItem('six-sigma-study:vocab:v1');if(raw===null)return false;const entries:unknown=JSON.parse(raw);return Array.isArray(entries)&&entries.every(item=>item&&typeof item==='object'&&typeof item.term==='string'&&typeof item.nextReviewAt==='string'&&Number.isFinite(Date.parse(item.nextReviewAt)));}catch{return false;}
}
export function getActivityDeviceId():Promise<string|undefined> {
  return transaction('readonly', async tx => (await requestValue<Identity|undefined>(tx.objectStore('meta').get('identity')))?.deviceId);
}
export async function listPendingLearningActivity():Promise<LearningActivitySnapshot[]>{
  return transaction('readonly',async tx=>(await requestValue<DayRecord[]>(tx.objectStore('days').getAll())).filter(record=>record.snapshot.revision>record.syncedRevision).map(record=>record.snapshot));
}
export async function acknowledgeLearningActivity(day:string,revision:number):Promise<void>{
  await transaction('readwrite',async tx=>{const store=tx.objectStore('days');const record=await requestValue<DayRecord|undefined>(store.get(day));if(record){record.syncedRevision=Math.max(record.syncedRevision,Math.min(revision,record.snapshot.revision));store.put(record);}});
}
export async function getLocalLearningActivity(day=shanghaiDay()):Promise<LearningActivitySnapshot|null>{
  return transaction('readonly',async tx=>(await requestValue<DayRecord|undefined>(tx.objectStore('days').get(day)))?.snapshot??null);
}

/** 4-second foreground dwell on visible source positions; it measures exposure, never comprehension. */
export function startReadingContactTracker(context:{bookId:string;version?:string;language:string}):()=>void{
  let previous=performance.now(),lastInteraction=previous,lastFlush=previous;let seconds=0;let sampledAt=new Date();let lastDay=shanghaiDay(sampledAt);
  const dwell=new Map<string,number>();const ready=new Set<string>();
  const touch=()=>{lastInteraction=performance.now();};
  const flush=()=>{if(seconds>=1){const elapsed=Math.min(15,Math.floor(seconds));const words=[...ready];seconds=0;ready.clear();void recordReadingContact(words,elapsed,sampledAt).catch(reportLearningActivityError);}};
  const reset=()=>{flush();dwell.clear();previous=performance.now();};
  const tick=()=>{
    const time=performance.now();const gap=time-previous;previous=time;
    if(gap>1800){flush();dwell.clear();return;} // Sleep / throttling breaks continuous dwell.
    const elapsed=Math.max(0,gap/1000);
    const now=new Date();const today=shanghaiDay(now);if(today!==lastDay){flush();seconds=0;ready.clear();dwell.clear();lastDay=today;}
    if(document.visibilityState!=='visible'||!document.hasFocus()||time-lastInteraction>90000||document.querySelector('[role="dialog"][aria-modal="true"],.readerMenu,.selectionActions')){dwell.clear();return;}
    const panel=document.querySelector('.readerPanel');if(!panel)return;
    const chrome=document.querySelector('.readerChrome');const top=Math.max(0,chrome?.getBoundingClientRect().bottom??0);
    const visible=(el:Element)=>{const r=el.getBoundingClientRect();if(!(r.width>0&&r.height>0&&r.top>=top&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth))return false;const cover=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return cover===el||(cover!==null&&el.contains(cover));};
    if(![...panel.querySelectorAll('[data-block-id]')].some(el=>{const r=el.getBoundingClientRect();return r.bottom>top&&r.top<innerHeight;}))return;
    seconds+=elapsed;sampledAt=now;
    const present=new Set<string>();
    if(context.language==='en')panel.querySelectorAll<HTMLElement>('[data-block-id]').forEach(block=>{
      block.querySelectorAll('.wordToken[data-source-start]').forEach((token,index)=>{if(!visible(token))return;const key=JSON.stringify([context.bookId,context.version??'',block.closest('[data-chapter-id]')?.getAttribute('data-chapter-id'),block.closest('[data-section-id]')?.getAttribute('data-section-id'),block.dataset.blockId,index]);
        present.add(key);const total=(dwell.get(key)??0)+elapsed;dwell.set(key,total);if(total>=4)ready.add(key);
      });
    });
    for(const key of dwell.keys())if(!present.has(key))dwell.delete(key);
    if(time-lastFlush>=5000){flush();lastFlush=time;}
  };
  const interval=window.setInterval(tick,1000);
  ['pointerdown','keydown','scroll','touchstart'].forEach(event=>window.addEventListener(event,touch,{passive:true,capture:true}));
  document.addEventListener('visibilitychange',reset);window.addEventListener('pagehide',reset);
  return()=>{clearInterval(interval);flush();['pointerdown','keydown','scroll','touchstart'].forEach(event=>window.removeEventListener(event,touch,true));document.removeEventListener('visibilitychange',reset);window.removeEventListener('pagehide',reset);};
}
