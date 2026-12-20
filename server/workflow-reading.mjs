import { dailyTasksEnabled } from './daily-delivery.mjs';
import {createPublicKey, verify} from 'node:crypto';
import {createPersonalObjectStore} from './personal-object-store.mjs';
import {createPersonalRepository} from './personal-repository.mjs';
import {createLearningActivityRepository,createLearningActivityStore} from './learning-activity-store.mjs';
import {shanghaiDay} from './learning-activity-schema.mjs';
import {loadReadingBrief,requestBody,validateReadingDraft} from './cloud-reading.mjs';
import {released} from './daily-delivery.mjs';
import {notifyMaterialCommitted} from './web-push.mjs';
import {readJsonRequest} from './personal-http.mjs';
import {refillEditorialReading} from './editorial-reading.mjs';

const issuer='https://token.actions.githubusercontent.com';
const audience='https://fly-view-personal.vercel.app/api/workflow-reading';
const repo='felix-zuo/six-sigma-study-app';
const branches=['refs/heads/main','refs/heads/feat/fly-view-personal-learning-090'];
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const dayOffset=(date,offset)=>new Date(Date.parse(date)+offset*86400000).toISOString().slice(0,10);
let keyCache;

async function findKey(kid) {
  if (!keyCache || Date.now()>=keyCache.until) {
    const res=await fetch(issuer+'/.well-known/jwks',{redirect:'error',signal:AbortSignal.timeout(8000)});
    if (!res.ok) throw Error('Signing keys unavailable');
    const {keys}=await res.json();
    if(!Array.isArray(keys)) throw Error('Invalid signing keys');
    keyCache={keys,until:Date.now()+300000};
  }
  return keyCache.keys.find(k=>k.kid===kid && k.kty==='RSA' && (!k.use || k.use==='sig'));
}

export async function permitsReadingWorkflow(request, now, resolveKey=findKey) {
  const match=/^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(request.headers.get('authorization')||'');
  if(!match || match[0].length>18000) return false;
  try {
    const header=JSON.parse(Buffer.from(match[1],'base64url'));
    const claim=JSON.parse(Buffer.from(match[2],'base64url'));
    const seconds=now.getTime()/1000;
    if(header.alg!=='RS256' || typeof header.kid!=='string' || header.kid.length>150 ||
       claim.iss!==issuer || claim.aud!==audience || !Number.isFinite(claim.exp) || claim.exp<=seconds || !Number.isFinite(claim.iat) || claim.iat>seconds+60 ||
       claim.exp-claim.iat>1800 || (claim.nbf!=null && (!Number.isFinite(claim.nbf)||claim.nbf>seconds+30)) ||
       String(claim.repository_id)!=='1276212027' || claim.repository?.toLowerCase()!==repo ||
       claim.repository_visibility!=='public' || !branches.includes(claim.ref) ||
       !['schedule','push','workflow_dispatch'].includes(claim.event_name) ||
       claim.workflow_ref?.toLowerCase()!==repo+'/.github/workflows/fly-reading.yml@'+claim.ref) return false;
    const key=await resolveKey(header.kid);
    return Boolean(key && verify('RSA-SHA256',Buffer.from(match[1]+'.'+match[2]),createPublicKey({key,format:'jwk'}),Buffer.from(match[3],'base64url')));
  } catch { return false; }
}

export function createWorkflowReadingHandler({env=process.env,clock=()=>new Date(),authorize=permitsReadingWorkflow,
  storeFactory=createPersonalObjectStore,activityStoreFactory=createLearningActivityStore,notify=notifyMaterialCommitted}={}) {
  return async request=>{
    const now=clock();
    if(!await authorize(request,now)) return reply({error:'unauthorized'},401);
    if(!['GET','POST'].includes(request.method)) return reply({error:'invalid_method'},405);
    let body;
    if(request.method==='POST'){try{body=await readJsonRequest(request);}catch{return reply({error:'invalid_request'},400);}}
    const date=request.method==='GET'?new URL(request.url).searchParams.get('date'):body?.date;
    const today=shanghaiDay(now);
    if(![today,dayOffset(today,1)].includes(date)) return reply({error:'invalid_date'},400);
    if(!dailyTasksEnabled(env)) return reply({status:'disabled',created:false});
    try{
      const options={env,signal:AbortSignal.any([request.signal,AbortSignal.timeout(25000)])};
      const store=storeFactory(options), library=createPersonalRepository(store);
      const reserve=new URL(request.url).searchParams.get('purpose')==='reserve';
      const id='daily-reading-'+date;
      if(reserve){
        const result=await refillEditorialReading({date,today,store,draft:request.method==='POST'?body.draft:undefined});
        if(request.method==='POST' || result.status==='ready')return reply(result);
      }else{
        const existing=await library.get(id);
        if(existing) return reply({status:existing.deletedAt?'deleted':'ready',created:false});
      }
      if(request.method==='GET'){
        const activity=createLearningActivityRepository(activityStoreFactory(options),()=>now);
        const brief=await loadReadingBrief(date,activity,library);
        if(reserve)brief.topic='a neighborly exchange or practical problem involving '+brief.topic;
        return reply({status:'prepare',brief,messages:requestBody(brief).messages});
      }
      let material;
      try{material=validateReadingDraft(body.draft,date,now.toISOString());}catch{return reply({error:'invalid_draft'},422);}
      try {await library.put({material,baseRevision:0});} catch (err) {if(!await library.get(id)) throw err;}
      const stored=await library.get(id);
      if(!stored) return reply({error:'unconfirmed'},503);
      if(!stored.deletedAt && released(stored,now.getTime())) await notify(stored,{env,now:now.getTime()}).catch(()=>{});
      return reply({status:stored.deletedAt?'deleted':'ready',created:!stored.deletedAt && stored.textEn===material.textEn});
    }catch{return reply({error:'reading_unavailable'},503);}
  };
}
