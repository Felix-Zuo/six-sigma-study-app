import { readingPhraseCards } from '../server/reading-phrase-cards.mjs';
import assert from 'node:assert/strict';
import { ensureCloudReading, verifyFreeReadingModel, cloudReadingBrief, CLOUD_READING_MODEL } from '../server/cloud-reading.mjs';
import { createPersonalRepository } from '../server/personal-repository.mjs';
const checks=[];
const test=async(name,run)=>{await run();checks.push(name);};
const clock=()=>new Date('2026-12-02T00:00:00.000Z');
const date='2026-12-02',id='daily-reading-'+date;
const token='synthetic-runtime-oidc-not-a-secret-000000';
const request=new Request('https://fly-view-personal.vercel.app/api/prepare',{method:'POST',headers:{'x-vercel-oidc-token':token}});
const env={VERCEL:'1',AI_GATEWAY_API_KEY:'forbidden-personal-key',OPENAI_API_KEY:'forbidden-provider-key'};
function memoryStore(){let version=0;const records=new Map();return{records,async readJson(path){return structuredClone(records.get(path)??null);},async createJson(path,value){if(records.has(path))return{created:false,...structuredClone(records.get(path))};const record={value:structuredClone(value),etag:String(++version)};records.set(path,record);return{created:true,...structuredClone(record)};},async replaceJson(path,value,etag){if(records.get(path)?.etag!==etag)return{replaced:false};const record={value:structuredClone(value),etag:String(++version)};records.set(path,record);return{replaced:true,etag:record.etag};},async listPaths(prefix){return[...records.keys()].filter(path=>path.startsWith(prefix));}};}
const catalog={data:[{id:CLOUD_READING_MODEL,type:'language',pricing:{input:'0',output:'0'}}]};
const details={data:{id:CLOUD_READING_MODEL,endpoints:[{provider_name:'nvidia',supported_parameters:['response_format'],pricing:{prompt:'0',completion:'0',internal_reasoning:'0',input_cache_read:'0',discount:0}}]}};
const paragraph1=`On Saturday morning, Maya opened a drawer to look for a spare battery and found a small notebook instead. She had bought it months earlier, hoping to keep track of ideas for her weekend projects. At the time, filling every page had seemed like a sensible goal. Yet the notebook contained only a shopping list and a sketch of a shelf she had never built.`;
const paragraph2=`For a moment, she felt the familiar urge to start over with a better system. Perhaps a colorful app would help, or a schedule divided into tiny steps. Then she noticed something about the sketch: the shelf was still a good idea. Her kitchen counter was crowded, and making a little space would solve a problem she actually had. She decided to spend twenty minutes measuring the wall before buying anything new.`;
const paragraph3=`That afternoon, a neighbor lent her a tape measure and suggested using a board left over from another project. The board was slightly too long, so they marked where it needed cutting and agreed to finish the job the following weekend. Nothing dramatic happened. The kitchen was still untidy, and Maya had not suddenly become an organized person. But she had turned a vague intention into a specific next step, and that felt different from simply making another list.`;
const paragraph4=`Looking back, she realized that the notebook had not failed her. She had expected it to do the difficult part: deciding what mattered and beginning before she felt fully prepared. From then on, she used it more casually. Some pages held rough drawings; others contained a single question. After a while, it became less of a record of everything she should achieve and more of an invitation to try one useful thing.`;
const draft={title:'One Useful Thing',article:[paragraph1,paragraph2,paragraph3,paragraph4].join('\n\n'),questions:['Why did Maya decide to measure the kitchen wall?','Can you describe a time when one small action helped you begin a project?','Do detailed plans make people more likely to act, or can they sometimes get in the way?']};
const completion=()=>({model:CLOUD_READING_MODEL,choices:[{finish_reason:'stop',message:{content:JSON.stringify(draft)}}]});
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
function setup({post,customCatalog=catalog,customDetails=details,store=memoryStore()}={}){
 const calls=[];const activity=memoryStore();
 const fetchImpl=async(url,options)=>{calls.push({url,options});assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');if(url.endsWith('/models'))return json(customCatalog);if(url.endsWith('/endpoints'))return json(customDetails);assert.equal(url,'https://ai-gateway.vercel.sh/v1/chat/completions');assert.equal(options.headers.Authorization,'Bearer '+token);return post?post(url,options):json(completion());};
 return{store,activity,calls,repository:createPersonalRepository(store),run:(extra={})=>ensureCloudReading({date,env,request,clock,storeFactory:()=>store,activityStoreFactory:()=>activity,fetchImpl,...extra})};
}
const existing=(deleted=false)=>({id,title:'Manually prepared original',category:'ielts',kind:'article',textEn:'This original text is preserved.',textZh:'',terms:[],summary:'',createdAt:clock().toISOString(),updatedAt:clock().toISOString(),revision:1,source:'desktop',...(deleted?{deletedAt:clock().toISOString()}: {})});
await test('zero-price proof rejects missing fields, fees, paid providers, and regional tiers',async()=>{
 assert.equal(verifyFreeReadingModel(catalog,details),true);
 for(const bad of [null,{...catalog,data:[{...catalog.data[0],pricing:{input:null,output:'0'}}]},{...catalog,data:[{...catalog.data[0],pricing:{input:'0',output:'0.000001'}}]}])assert.equal(verifyFreeReadingModel(bad,details),false);
 for(const pricing of [{prompt:'0',completion:'0',request:'1'},{prompt:'0',completion:'0',regional:{us:'0.1'}},{prompt:'0',completion:'0',unknown:'free'}])assert.equal(verifyFreeReadingModel(catalog,{data:{...details.data,endpoints:[{...details.data.endpoints[0],pricing}]}}),false);
 assert.equal(verifyFreeReadingModel(catalog,{data:{...details.data,endpoints:[{...details.data.endpoints[0],provider_name:'another-paid-provider'}]}}),false);
});
await test('public brief keeps B2-C1 and derives only a shorter workload from real review totals',async()=>{
 const summary={devices:[{deviceId:'private-device-marker',notes:'private-note-marker'}],focusTerms:[{term:'private-term-marker'}],totals:{reviews:{word:{again:3,fuzzy:2,remembered:1},phrase:{again:2,fuzzy:1,remembered:0}}}};
 const brief=cloudReadingBrief(date,summary);assert.equal(brief.level,'B2–C1');assert.equal(brief.targetWords,'270–290');assert.equal(brief.focus,'personal narrative and clear sequence');assert.ok(!JSON.stringify(brief).includes('private-'));
 assert.equal(cloudReadingBrief('2026-12-09',null).focus,'cause, contrast, and everyday workplace communication');
 assert.equal(cloudReadingBrief('2026-12-16',null).focus,'comparison, concession, and thoughtful IELTS opinions');
 assert.equal(cloudReadingBrief('2026-12-23',null).expressions.length,4);
 assert.equal(cloudReadingBrief('2026-12-30',null).focus,brief.focus);
 const flagged={...summary,devices:[{focusTerms:[{term:'come in handy',state:'again',evidence:'fsrs-self-rating'},
    {term:'private-term-marker',state:'fuzzy',evidence:'fsrs-self-rating'}, {term:'on paper',state:'due',evidence:'schedule'}]}]};
 const practice=cloudReadingBrief(date,flagged).expressions;
 assert.equal(practice[0],'come in handy');assert.ok(!practice.includes('private-term-marker')&&!practice.includes('on paper'));
 assert.equal(cloudReadingBrief(date,null,null,[null,summary]).targetWords,'270–290');
});
await test('missing runtime OIDC does not fall back to personal keys or call the model',async()=>{
 const s=setup();const out=await s.run({request:new Request('https://local.invalid'),env});assert.equal(out.code,'oidc_unavailable');assert.equal(s.calls.length,0);
 const local=await s.run({env:{...env,VERCEL:'0',VERCEL_OIDC_TOKEN:token}});assert.equal(local.code,'oidc_unavailable');assert.equal(s.calls.length,0);
});
await test('existing manual draft and tombstone return immediately without inference or statistics',async()=>{
 for(const deleted of [false,true]){const s=setup();await s.repository.put({material:existing(deleted),baseRevision:0});const out=await s.run();assert.equal(out.status,deleted?'deleted':'ready');assert.equal(out.created,false);assert.equal(s.calls.length,0);}
});
await test('one verified free request saves 270-350 English words and three questions with no glosses',async()=>{
 const s=setup();const out=await s.run();assert.equal(out.status,'ready');assert.equal(out.created,true);
 const post=s.calls.find(c=>c.options.method==='POST');const body=JSON.parse(post.options.body);assert.equal(body.model,CLOUD_READING_MODEL);assert.deepEqual(body.providerOptions.gateway.only,['nvidia']);assert.deepEqual(body.providerOptions.gateway.models,[]);assert.ok(!post.options.body.includes(token));assert.ok(!JSON.stringify(s.calls).includes('forbidden-personal-key'));
 const material=await s.repository.get(id);assert.equal(material.textZh,'');assert.ok(material.terms.length >= 3 && material.terms.every(card => material.textEn.includes(card.sourceSentence) && card.contextMeaning && card.usageTip));assert.ok(material.textEn.endsWith(draft.questions[2]));assert.ok(material.summary.includes('非真题'));assert.equal(material.revision,1);
 const count=s.calls.length;assert.equal((await s.run()).created,false);assert.equal(s.calls.length,count);
});
await test('price change prevents inference and creates no article',async()=>{
 const s=setup({customDetails:{data:{...details.data,endpoints:[{...details.data.endpoints[0],pricing:{prompt:'0',completion:'0.01'}}]}}});assert.equal((await s.run()).code,'free_model_unverified');assert.equal(s.calls.filter(c=>c.options.method==='POST').length,0);assert.equal(await s.repository.get(id),null);
});
await test('eligibility errors are pending and the daily immutable attempt budget stops after three',async()=>{
 const s=setup({post:()=>json({error:{message:'provider debug secret-marker'}},403)});
 for(let i=0;i<3;i++){const out=await s.run();assert.equal(out.code,'gateway_eligibility');assert.ok(!JSON.stringify(out).includes('secret-marker'));}
 assert.equal((await s.run()).code,'attempts_exhausted');assert.equal(s.calls.filter(c=>c.options.method==='POST').length,3);assert.equal(await s.repository.get(id),null);
});
await test('concurrent preparation shares a durable lease and publishes at most one article',async()=>{
 let release,started;const began=new Promise(resolve=>{started=resolve;});const s=setup({post:()=>{started();return new Promise(resolve=>{release=()=>resolve(json(completion()));});}});
 const first=s.run();await began;const second=await s.run();assert.equal(second.code,'generation_in_progress');release();assert.equal((await first).created,true);assert.equal(s.calls.filter(c=>c.options.method==='POST').length,1);
});
await test('manual draft or tombstone arriving during inference wins without overwrite',async()=>{
 for(const deleted of [false,true]){let s;s=setup({post:async()=>{await s.repository.put({material:existing(deleted),baseRevision:0});return json(completion());}});const out=await s.run();assert.equal(out.status,deleted?'deleted':'ready');assert.equal(out.created,false);assert.equal((await s.repository.get(id)).title,'Manually prepared original');}
});
await test('truncated or invalid drafts remain pending and never occupy the daily material ID',async()=>{
 for(const value of [{...completion(),choices:[{finish_reason:'length',message:{content:JSON.stringify(draft)}}]}, {...completion(),choices:[{finish_reason:'stop',message:{content:JSON.stringify({...draft,article:'Too short.'})}}]}, {...completion(),model:'a-paid-fallback'}]){const s=setup({post:()=>json(value)});assert.equal((await s.run()).code,'invalid_draft');assert.equal(await s.repository.get(id),null);}
});
await test('timeout is bounded, does not retry inference, and leaks no response details',async()=>{
 const s=setup({post:(_,options)=>new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('secret-provider-error')),{once:true}))});
 const timer=setTimeout(()=>{},100);const out=await s.run({timeoutMs:25});clearTimeout(timer);assert.equal(out.code,'generation_timeout');assert.ok(!JSON.stringify(out).includes('secret-provider'));assert.equal(await s.repository.get(id),null);
});
await test('activity read failure and invalid target date cannot trigger model requests',async()=>{
 const s=setup();const out=await s.run({activityStoreFactory:()=>({listPaths:async()=>{throw new Error('private activity unavailable');}})});assert.equal(out.code,'activity_unavailable');assert.equal(s.calls.length,0);
 await assert.rejects(()=>s.run({date:'2027-01-01'}),e=>e.code==='invalid_reading_date');assert.equal(s.calls.length,0);
});
console.log(JSON.stringify({ok:true,mocked:'Blob and model HTTP; no live inference, credentials or private learning content',checks},null,2));

{
  const passage = 'Looking back, the best part was the walk.\n\nThat said, I missed my bus. My outlook back then was different.';
  const cards = readingPhraseCards(passage);
  assert.deepEqual(cards.map(card => card.term), ['Looking back', 'That said']);
  for (const card of cards) {
    assert.ok(passage.includes(card.sourceSentence));
    assert.ok(card.sourceSentence.includes(card.term));
    assert.ok(card.contextMeaning && card.usageTip && card.exampleEn);
  }
  assert.deepEqual(readingPhraseCards('The book at the timer was mine.'), []);
}

{
  const prior = {title:'private example', terms:[{term:'BY HEART',sourceSentence:'private sentence'},{term:'Private Example'}]};
  const next = cloudReadingBrief(date, undefined, prior);
  assert.ok(next.expressions.includes('by heart'));
  assert.equal(next.expressions.length, 4);
  assert.ok(!JSON.stringify(next).toLowerCase().includes('private'));
  assert.ok(!cloudReadingBrief(date, undefined, {...prior, deletedAt:'2026-12-01'}).expressions.includes('by heart'));
}
