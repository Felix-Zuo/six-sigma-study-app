// Full app UI in an isolated Chromium. Synthetic materials, HTTP and Capacitor
// App callbacks only; this does not verify an actual Android alarm or permission.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { build, preview } from 'vite';

const root = process.cwd();
const artifacts = path.resolve('.qa/daily-learning'); fs.mkdirSync(artifacts, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fly-view-daily-ui-'));
const browserPath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(fs.existsSync);
if (!browserPath) throw new Error('Chromium required; set CHROME_PATH.');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const stamp = '2026-12-01T00:00:00.000Z';
const fixture = (id, title, textEn = 'A quiet walk gives us time to notice small changes.', textZh = '') => ({ id, title, category: 'general', kind: 'article', textEn, textZh, summary: '', terms: [], createdAt: stamp, updatedAt: stamp, revision: 1, source: 'desktop' });
const article = date => fixture(`daily-reading-${date}`, `Synthetic daily reading ${date}`);
const plan = fixture('fly-learning-plan-v1', '合成学习计划', '', '下次练习目标\n复述一个生活中的变化。');
const bridge = `
export const App = {
 async addListener(name, listener) { const list = window.__qaAppListeners ??= {}; (list[name] ??= new Set()).add(listener); return { remove: async () => list[name].delete(listener) }; },
 async getLaunchUrl() { return {url: window.__qa.launch || ''}; },
 async toggleBackButtonHandler() {}, async exitApp() { window.__qa.exits++; }, async getInfo(){return {version:'0.9.2',build:'902'};}
};`;
const setup = `(() => {
 const RealDate = Date;
 window.__qa = { now:RealDate.parse('2026-12-02T07:00:00+08:00'), cloud:{}, calls:[], posts:0, exits:0, blockLists:false, offline:false, held:{}, releases:{}, catalogDelay:0, ...JSON.parse(sessionStorage.getItem('qa-daily-start') || '{}') };
 sessionStorage.removeItem('qa-daily-start');
 class TestDate extends RealDate { constructor(...args){super(...(args.length ? args : [window.__qa.now]));} static now(){return window.__qa.now;} }
 window.Date=TestDate;
 Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>!window.__qa.offline});
 window.__qaSetTime = value => {window.__qa.now=RealDate.parse(value);window.dispatchEvent(new Event('focus'));};
 window.__qaSendUrl = url => {for(const listener of window.__qaAppListeners?.appUrlOpen || [])listener({url});};
 const actual=fetch.bind(window); const json=(value,status=200)=>Promise.resolve(new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}}));
 window.fetch=async(input,options={})=>{
  const url=new URL(typeof input==='string'?input:input.url,location.href);
  if(url.origin===location.origin){if(window.__qa.catalogDelay && /catalog\\.json$/.test(url.pathname))await new Promise(r=>setTimeout(r,window.__qa.catalogDelay));return actual(input,options);}
  if(url.origin!=='https://fly-view-personal.vercel.app')throw new Error('Unexpected external service');
  const id=url.searchParams.get('id');window.__qa.calls.push({path:url.pathname,id,method:options.method||'GET'});
  if(window.__qa.offline)throw new TypeError('Synthetic offline');
  if(url.pathname==='/api/release')return json({},404);
  if(options.headers?.Authorization!=='Bearer synthetic-only-daily-token')return json({},401);
  const hold=key=>new Promise((resolve,reject)=>{window.__qa.releases[key]=resolve;options.signal?.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true});});
  if(url.pathname==='/api/materials'){
   if(options.method==='POST')throw new Error('Synthetic daily acceptance must not upload user material');
   if(url.searchParams.has('changeToken')){const bytes=new TextEncoder().encode(JSON.stringify(window.__qa.cloud)+Math.floor(window.__qa.now/60000));const hash=await crypto.subtle.digest('SHA-256',bytes);return json({token:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')});}
   if(!id){if(window.__qa.blockLists)await hold('list');return json({materials:Object.values(window.__qa.cloud).filter(m=>m.id!==window.__qa.wrongId),hasMore:false});}
   if(window.__qa.held[id])await hold(id);
   if(window.__qa.wrongId===id)return json({materials:[{...window.__qa.cloud[id],id:'wrong-returned-id'}],hasMore:false});
   return json({materials:window.__qa.cloud[id]?[window.__qa.cloud[id]]:[],hasMore:false});
  }
  if(url.pathname==='/api/learning-activity'){const body=JSON.parse(options.body);return json({deviceId:body.deviceId,day:body.day,acceptedRevision:body.revision});}
  if(url.pathname==='/api/daily-report'){
   window.__qa.posts++;const body=JSON.parse(options.body);const reportId='daily-report-'+body.date;
   if(!window.__qa.allowReport)return json({materialId:reportId,created:false,pending:true},202);
   window.__qa.cloud[reportId]={id:reportId,title:'合成学习日报 '+body.date,category:'general',kind:'memo',textEn:'',textZh:'设备记录未完整覆盖当天，缺失的学习情况未知。',terms:[],summary:'',createdAt:'2026-12-01T00:00:00.000Z',updatedAt:'2026-12-01T00:00:00.000Z',revision:1,source:'desktop'};
   return json({materialId:reportId,created:true});
  }
  return json({},404);
 };
})();`;
let browser, vite, ws, cdp, evaluate;
let phase = 'startup'; const checks = []; const errors = []; const screenshots = [];
async function until(label, predicate, timeout = 20000) { const deadline = Date.now() + timeout; while (Date.now() < deadline) { if (await predicate()) return; await pause(60); } throw new Error(`Timeout: ${label}`); }
try {
 const options = { configFile: path.join(root, 'apps/reader/vite.config.ts'), root: path.join(root, 'apps/reader'), logLevel: 'error',
  plugins: [{name:'synthetic-app-bridge',enforce:'pre',resolveId(id){if(id==='@capacitor/app')return '\0synthetic-app-bridge';},load(id){if(id==='\0synthetic-app-bridge')return bridge;}}],
  build:{outDir:path.join(profile,'build'),emptyOutDir:true} };
 await build(options); vite = await preview({...options,preview:{host:'127.0.0.1',port:0,strictPort:false}});
 const appUrl = `http://127.0.0.1:${vite.httpServer.address().port}/`;
 browser=spawn(browserPath,['--headless=new','--disable-gpu','--no-sandbox','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
 await until('Chromium',async()=>fs.existsSync(path.join(profile,'DevToolsActivePort')));
 const port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0];
 const pages=await(await fetch(`http://127.0.0.1:${port}/json`)).json();
 ws=new WebSocket(pages.find(page=>page.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 let sequence=0;const pending=new Map();
 ws.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.method==='Runtime.exceptionThrown')errors.push({phase,text:data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text});if(data.method==='Runtime.consoleAPICalled'&&data.params.type==='error')errors.push({phase,text:data.params.args.map(a=>a.value||a.description).join(' ')});const job=pending.get(data.id);if(job){pending.delete(data.id);clearTimeout(job.timer);data.error?job.reject(new Error(JSON.stringify(data.error))):job.resolve(data.result);}});
 cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject,timer:setTimeout(()=>reject(new Error(`CDP timeout ${method}`)),25000)});ws.send(JSON.stringify({id,method,params}));});
 evaluate=async expression=>{const result=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result?.value;};
 const click=async selector=>assert.ok(await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e?.scrollIntoView({block:'center'});e?.click();return !!e;})()`),`Missing ${selector}`);
 const button=async(label,scope='body')=>assert.ok(await evaluate(`(()=>{const e=Array.from(document.querySelector(${JSON.stringify(scope)})?.querySelectorAll('button')||[]).find(e=>e.textContent.includes(${JSON.stringify(label)}));e?.scrollIntoView({block:'center'});e?.click();return !!e;})()`),`Missing button ${label}`);
 const view=async name=>until(`view ${name}`,()=>evaluate(`document.querySelector('[data-app-view]')?.dataset.appView===${JSON.stringify(name)}&&!document.documentElement.dataset.transitionKind`));
 const dailyText=()=>evaluate("document.querySelector('.fv-daily-learning')?.textContent||''");
 const reader=async id=>{await view('reader');await until('exact reader ID',()=>evaluate(`document.querySelector('[data-app-view="reader"]')?.dataset.bookId===${JSON.stringify('personal-'+id)}&&!!document.querySelector('.readerPanel')`));};
 // The app de-duplicates physical back events using the monotonic clock.
 // Advancing the simulated study date alone does not model a second press.
 const back=async()=>{await pause(100);await evaluate("window.__qa.now+=100;document.dispatchEvent(new Event('backbutton'))");await view('home');};
 const screenshot=async name=>{await evaluate('window.scrollTo(0,0)');await pause(150);const overflow=await evaluate('document.documentElement.scrollWidth-document.documentElement.clientWidth');assert.ok(overflow<=1,`${name} horizontal overflow ${overflow}`);const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(artifacts,name+'.png'),Buffer.from(shot.data,'base64'));screenshots.push(name+'.png');checks.push({name,overflow});};
 await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Page.addScriptToEvaluateOnNewDocument',{source:setup});
 await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await cdp('Page.navigate',{url:appUrl});await view('home');

 phase='unpaired and normal pairing';
 await until('connection call to action',async()=>(await dailyText()).includes('连接个人空间后'));
 assert.ok(!(await dailyText()).includes('已保存在本机'));assert.equal(await evaluate("document.querySelectorAll('[data-daily-kind=article] button').length"),1);assert.ok(!(await dailyText()).includes('今日学习回顾'));await screenshot('mobile-unpaired');
 await button('连接个人空间','.fv-daily-learning');await view('settings');
 const code=Buffer.from(JSON.stringify({endpoint:'https://fly-view-personal.vercel.app',token:'synthetic-only-daily-token'})).toString('base64url');
 await evaluate(`(()=>{const input=document.querySelector('#personal-pairing-code');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(code)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await button('连接并同步');await until('paired',()=>evaluate("document.body.textContent.includes('已连接个人空间')"));await button('学习','nav[aria-label="主导航"]');await view('home');
 await until('before release',async()=>(await dailyText()).includes('今日原文将在早晨更新'));
 assert.equal(await evaluate('window.__qa.posts'),0);await screenshot('mobile-before-release');
 checks.push({name:'unpaired-pair-through-settings-no-false-delivery',passed:true});

 phase='wrong ID and independent single material';
 await evaluate(`window.__qa.cloud[${JSON.stringify(article('2026-12-02').id)}]=${JSON.stringify(article('2026-12-02'))};window.__qa.cloud['fly-learning-plan-v1']=${JSON.stringify(plan)};window.__qa.blockLists=true;window.__qa.wrongId='daily-reading-2026-12-02';window.__qaSetTime('2026-12-02T07:31:00+08:00');window.dispatchEvent(new Event('online'));`);
 await until('wrong ID rejected',async()=>(await dailyText()).includes('返回的材料与本次请求不一致'));
 assert.ok(!(await dailyText()).includes('Synthetic daily reading'));
 await evaluate("window.__qa.wrongId=null");await button('重试打开','[data-daily-kind="article"]');await reader('daily-reading-2026-12-02');
 assert.ok(await evaluate("document.querySelector('.readerPanel').textContent.includes('quiet')"));await screenshot('mobile-reading');
 await back();await until('delivered',async()=>(await dailyText()).includes('已保存在本机'));await screenshot('mobile-delivered');
 checks.push({name:'wrong-ID-blocked-exact-ID-open-during-stalled-full-sync',passed:true});

 phase='plan and offline saved copy';
 await button('查看计划','.fv-daily-learning');await reader('fly-learning-plan-v1');
 assert.ok(await evaluate("document.querySelector('.readerPanel').textContent.includes('下次练习目标')"));await back();
 await evaluate("window.__qa.offline=true;window.dispatchEvent(new Event('offline'));window.dispatchEvent(new Event('focus'))");
 await button('开始阅读','[data-daily-kind="article"]');await reader('daily-reading-2026-12-02');await back();
 checks.push({name:'plan-next-target-visible-and-offline-saved-article-readable',passed:true});

 phase='Shanghai midnight and expired notification';
 await evaluate("window.__qaSetTime('2026-12-03T00:01:00+08:00')");
 await until('next Shanghai day',()=>evaluate("document.querySelector('.fv-daily-learning')?.dataset.dailyDate==='2026-12-03'"));
 assert.ok(!(await evaluate("document.querySelector('[data-daily-kind=article]').textContent")).includes('已保存在本机'));
 await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 const coverPoint=await evaluate("(()=>{const r=document.querySelector('.issue-cover').getBoundingClientRect();return {x:r.right-45,y:r.top+55}})()");
 await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[coverPoint]});
 await cdp('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:coverPoint.x-115,y:coverPoint.y+3}]});
 await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await until('horizontal swipe selected yesterday without opening',()=>evaluate("document.querySelector('.issue-dateline time')?.dateTime==='2026-12-02'"));
 await click('button[aria-label="更新一期"]');await until('return to current issue',()=>evaluate("document.querySelector('.issue-dateline time')?.dateTime==='2026-12-03'"));
 await click('button[aria-label="更早一期"]');
 await until('past edition selected',()=>evaluate("document.querySelector('.issue-dateline time')?.dateTime==='2026-12-02'"));
 assert.equal(await evaluate("document.querySelector('button[aria-label=更早一期]').disabled"),true);
 await screenshot('mobile-past-edition');
 await button('开始阅读','[data-daily-kind="article"]');await reader('daily-reading-2026-12-02');await back();
 checks.push({name:'archive-opens-exact-offline-issue-after-midnight',passed:true});
 await evaluate("window.__qaSendUrl('flyview://daily?kind=article&date=2026-12-02')");
 await until('expired notification explanation',async()=>(await dailyText()).includes('2026-12-02 的旧提醒'));
 await screenshot('mobile-expired');await button('查看 2026-12-02','.fv-daily-learning-notice');await reader('daily-reading-2026-12-02');await back();
 const countBefore=await evaluate('window.__qa.calls.length');
 await evaluate("window.__qaSendUrl('flyview://daily?kind=article&date=2026-12-04')");await until('future reminder',async()=>(await dailyText()).includes('尚未到日期'));
 assert.equal(await evaluate(`window.__qa.calls.slice(${countBefore}).some(c=>c.id==='daily-reading-2026-12-04')`),false);
 checks.push({name:'midnight-does-not-relabel-yesterday-expired-exact-date-future-not-fetched',passed:true});

 phase='notification wait and native back cancellation';
 await evaluate(`window.__qa.offline=false;window.__qa.cloud['daily-reading-2026-12-03']=${JSON.stringify(article('2026-12-03'))};window.__qa.held['daily-reading-2026-12-03']=true;window.__qaSetTime('2026-12-03T07:31:00+08:00');window.__qaSendUrl('flyview://daily?kind=article&date=2026-12-03');`);
 await until('waiting exact material',()=>evaluate("!!window.__qa.releases['daily-reading-2026-12-03']&&!!document.querySelector('.fv-daily-learning-opening button')"));
 await back();await until('pending notification cancelled',async()=>(await dailyText()).includes('已取消打开'));assert.equal(await evaluate('window.__qa.exits'),0);
 await evaluate("window.__qa.held['daily-reading-2026-12-03']=false;window.__qa.releases['daily-reading-2026-12-03']?.()");await pause(400);await view('home');
 checks.push({name:'back-cancels-pending-open-late-result-does-not-navigate',passed:true});

 phase='leaving a pending notification does not reopen on return';
 await evaluate("window.__qa.held['daily-report-2026-12-03']=true;window.__qaSendUrl('flyview://daily?kind=report&date=2026-12-03')");
 await until('report opening pending',()=>evaluate("!!document.querySelector('.fv-daily-learning-opening button')"));
 await button('材料','nav[aria-label="主导航"]');await view('library');
 await evaluate("window.__qa.held['daily-report-2026-12-03']=false;window.__qa.releases['daily-report-2026-12-03']?.()");
 await button('学习','nav[aria-label="主导航"]');await view('home');await pause(200);
 assert.equal(await evaluate("!!document.querySelector('.fv-daily-learning-opening button')"),false);
 checks.push({name:'navigating-away-clears-pending-notification',passed:true});

 phase='cold notification before delayed catalog';
 const coldStart = {now:Date.parse('2026-12-04T07:31:00+08:00'),cloud:{'daily-reading-2026-12-04':article('2026-12-04')},launch:'flyview://daily?kind=article&date=2026-12-04',catalogDelay:1500};
 await evaluate(`sessionStorage.setItem('qa-daily-start',${JSON.stringify(JSON.stringify(coldStart))})`);
 await cdp('Page.reload');await reader('daily-reading-2026-12-04');await pause(1700);await reader('daily-reading-2026-12-04');await back();
 checks.push({name:'cold-launch-opens-saved-exact-ID-catalog-cannot-reset-reader',passed:true});

 phase='automatic report waits for useful records, then arrives without a check-in';
 await evaluate("window.__qaSetTime('2026-12-04T17:00:00+08:00')");
 await until('automatic report attempted',()=>evaluate("window.__qa.posts>0&&!window.__qa.cloud['daily-report-2026-12-04']"));
 await until('empty snapshot stays pending',async()=>(await dailyText()).includes('等待学习记录整理'));
 assert.equal(await evaluate("!!document.querySelector('[data-daily-kind=report] button')"),false);
 await evaluate("window.__qa.allowReport=true;window.__qaSetTime('2026-12-04T17:02:00+08:00')");
 await until('report automatically cached',()=>evaluate("!!document.querySelector('[data-daily-kind=report] button[aria-label=打开日报]')"));
 const postsAfterCreated=await evaluate('window.__qa.posts');
 await click('[data-daily-kind="report"] button[aria-label="打开日报"]');await reader('daily-report-2026-12-04');
 assert.ok(await evaluate("document.querySelector('.readerPanel').textContent.includes('缺失的学习情况未知')"));await screenshot('mobile-report');
 await back();await evaluate("window.dispatchEvent(new Event('focus'))");await pause(250);
 await click('[data-daily-kind="report"] button[aria-label="打开日报"]');await reader('daily-report-2026-12-04');assert.equal(await evaluate('window.__qa.posts'),postsAfterCreated);await back();
 checks.push({name:'automatic-report-202-pending-no-empty-artifact-GET-POST-GET-no-repeat',passed:true});

 phase='new ordinary private material arrives and notification opens saved copy';
 const ordinary=fixture('synthetic-new-private-article','A new private reading');
 await evaluate(`window.__qa.cloud[${JSON.stringify(ordinary.id)}]=${JSON.stringify(ordinary)};window.__qaSetTime('2026-12-04T17:04:00+08:00')`);
 await button('材料','nav[aria-label="主导航"]');await view('library');
 await until('arbitrary new material automatically in library',()=>evaluate("document.body.textContent.includes('A new private reading')"));
 await button('学习','nav[aria-label="主导航"]');await view('home');
 await evaluate("window.__qa.offline=true;window.__qaSendUrl('flyview://material?id=synthetic-new-private-article')");await reader(ordinary.id);await back();
 checks.push({name:'full-library-auto-refresh-new-nondaily-material-offline-notification-open',passed:true});
 await evaluate("window.__qa.offline=false");

 phase='deleted report and responsive home';
 const deleted={...fixture('daily-report-2026-12-05','Deleted synthetic report'),deletedAt:stamp};
 await evaluate(`window.__qa.cloud['daily-report-2026-12-05']=${JSON.stringify(deleted)};window.__qaSetTime('2026-12-05T17:00:00+08:00')`);
 await until('retry the deleted report',()=>evaluate(`(() => {
   const report = document.querySelector('[data-daily-kind="report"]');
   const retry = report?.querySelector('button');
   if (!report?.textContent.includes('这份材料已移除') || retry?.textContent.trim() !== '重试' || retry.disabled) return false;
   retry.click();
   return true;
 })()`));await until('delete rechecked',()=>evaluate("!document.querySelector('.fv-daily-learning-opening button')"));assert.equal(await evaluate('window.__qa.posts'),postsAfterCreated);await view('home');
 await screenshot('mobile-home');
 for(const width of [320,1280]){await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});await screenshot(width===320?'small-home':'desktop-home');}
 checks.push({name:'deleted-report-not-regenerated',passed:true});
 assert.deepEqual(errors,[]);
 const report={ok:true,profile:'isolated temporary Chromium',mocked:'HTTP and Capacitor App launch/listener callbacks; no real cloud, account, AI or Android notification',checks,errors,screenshots};
 fs.writeFileSync(path.join(artifacts,'report.json'),JSON.stringify(report,null,2));fs.rmSync(path.join(artifacts,'failure.png'),{force:true});console.log(JSON.stringify(report,null,2));
}catch(error){let ui;try{ui=await evaluate?.("({view:document.querySelector('[data-app-view]')?.dataset.appView,daily:document.querySelector('.fv-daily-learning')?.textContent,headings:Array.from(document.querySelectorAll('h1,h2')).map(e=>e.textContent)})");const shot=await cdp?.('Page.captureScreenshot',{format:'png'});if(shot)fs.writeFileSync(path.join(artifacts,'failure.png'),Buffer.from(shot.data,'base64'));}catch{}const report={ok:false,phase,error:error.stack,ui,errors,checks,screenshots};fs.writeFileSync(path.join(artifacts,'report.json'),JSON.stringify(report,null,2));console.error(JSON.stringify(report,null,2));process.exitCode=1;
}finally{ws?.close();browser?.kill();await vite?.close();if(path.dirname(path.resolve(profile))!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('fly-view-daily-ui-'))throw new Error('Unsafe temporary profile path');try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}
