// Real mobile Chromium with synthetic records and a disposable profile. No private service calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { build, preview } from 'vite';
const root = process.cwd();
const output = path.join(root, '.qa/reader-experience');
fs.mkdirSync(output, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fly-view-reader-'));
const executable = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].filter(Boolean).find(fs.existsSync);
assert.ok(executable, 'Chromium is required');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const stamp = '2026-12-02T00:00:00.000Z';
const phrase = { term: 'play it by ear', meaningZh: '视情况而定', sourceSentence: "If the weather changes, we can play it by ear.", contextMeaning: '这里指不用现在决定，等天气明确后再安排。', usageTip: '用于需要根据实际情况灵活安排的日常对话。', exampleEn: "Let's play it by ear and choose a café later.", exampleZh: '我们看情况，晚一点再选咖啡馆。' };
const title = 'Practice · A flexible weekend';
const textEn = [title, 'A short walk can make an ordinary weekend feel different. I usually choose a route before leaving home, but I do not need to plan every minute.', phrase.sourceSentence,
  ...Array.from({ length: 8 }, (_, i) => `A small change ${i + 1} can be useful. We can leave some time free and decide what feels right. Listening to a friend often gives us another idea.`),
  'IELTS Speaking Practice', '1. How do you usually plan a weekend?', '2. When is it useful to change your plans?', '3. Do you prefer a detailed plan or a flexible one?'].join('\n\n');
const base = { category: 'general', kind: 'article', textZh: '周末可以留一点空闲。如果天气有变化，我们可以到时再定。', summary: 'An original practice passage about flexible plans.', terms: [], createdAt: stamp, updatedAt: stamp, revision: 1, source: 'desktop' };
const materials = [
  ...Array.from({ length: 14 }, (_, i) => ({ ...base, id: `qa-reader-${String(i).padStart(2, '0')}`, title: `Practice ${String(i + 1).padStart(2, '0')} · Everyday choices`, textEn: 'A small choice can change your day. You can try a new route or call a friend.' })),
  { ...base, id: 'qa-reader-target', title, textEn, terms: [phrase] },
  { ...base, id: 'qa-reader-plan', kind: 'memo', title: '四周练习计划（示例）', textEn: '', textZh: '四周练习计划（示例）\n\n第1周：先开口\n每天挑一个日常问题，用两三句话回答。\n\n第2周：说得具体\n在回答里加上一个例子。\n\n第3周：接住追问\n请朋友追问为什么，再补一句原因。\n\n第4周：回看进步\n重新回答第一周的问题，记下仍然想练的表达。' },
  { ...base, id: 'qa-reader-report', kind: 'memo', title: '英语学习日报（示例）', textEn: '', textZh: '英语学习日报（示例）\n\n可核实的记录\n阅读接触 48 秒；可见英文词位 86 个。\n\n统计覆盖与未知\n这只是已同步的部分记录，不能据此判断没有学习。\n\n接下来的建议\n挑一个表达，说一句自己的话。' },
  { ...base, id: 'qa-reader-long', title: 'Long line check', textEn: 'Long words should wrap: ' + 'extraordinarily'.repeat(20) + '\n\nTry it yourself\nUse a short answer.' },
];
let browser, server, ws, evaluate, cdp; let phase = 'build';
const checks = [], screenshots = [], errors = [];
const until = async (label, check) => { for (let i = 0; i < 180; i++) { if (await check()) return; await sleep(100); } throw Error(`Timed out: ${label}`); };
try {
  const config = { configFile: path.join(root, 'apps/reader/vite.config.ts'), root: path.join(root, 'apps/reader'), build: { outDir: path.join(profile, 'app'), emptyOutDir: true }, logLevel: 'error' };
  await build(config); server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
  browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  await until('browser', () => fs.existsSync(path.join(profile, 'DevToolsActivePort')));
  const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', event => { const message = JSON.parse(event.data), job = pending.get(message.id);
    if (message.method === 'Runtime.exceptionThrown') errors.push({ phase, text: message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text });
    if (job) { pending.delete(message.id); clearTimeout(job.timer); message.error ? job.reject(Error(JSON.stringify(message.error))) : job.resolve(message.result); }
  });
  cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject, timer: setTimeout(() => reject(Error(`CDP ${method}`)), 25000) }); ws.send(JSON.stringify({ id, method, params })); });
  evaluate = async expression => { const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); return result.result?.value; };
  const view = name => until(`view ${name}`, () => evaluate(`document.querySelector('[data-app-view]')?.dataset.appView===${JSON.stringify(name)}&&!document.documentElement.dataset.transitionKind`));
  const tap = async selector => {
    const point = await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing ${selector}');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point }); await sleep(100);
  };
  const textButton = async (selector, text) => { await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e)throw Error('Button missing');e.dataset.qaTap='true'})()`); await tap('[data-qa-tap="true"]'); await evaluate(`document.querySelector('[data-qa-tap="true"]')?.removeAttribute('data-qa-tap')`); };
  const search = async value => { await evaluate(`(()=>{const e=document.querySelector('[aria-label="搜索学习材料"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`); await sleep(150); };
  const shot = async name => { const file = path.join(output, `${name}.png`); const capture = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(capture.data, 'base64')); screenshots.push(file); };
  const noOverflow = async () => assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), `Horizontal overflow during ${phase}`);
  const back = async () => { await tap('[data-reader-back]'); await view('library'); };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{const original=fetch;window.__qaExternalCalls=0;window.fetch=async(input,init)=>{const u=new URL(typeof input==='string'?input:input.url,location.href);if(u.origin!==location.origin){window.__qaExternalCalls++;return new Response('{}',{status:503})}return original(input,init)};})();` });
  await cdp('Page.navigate', { url: `http://127.0.0.1:${server.httpServer.address().port}/` }); await view('home');
  await evaluate(`new Promise((resolve,reject)=>{const r=indexedDB.open('fly-view-personal-library');r.onsuccess=()=>{const db=r.result;const tx=db.transaction('materials','readwrite');for(const material of ${JSON.stringify(materials)})tx.objectStore('materials').put({material,id:material.id,baseRevision:1,dirty:false});tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>reject(tx.error)};})`);
  await cdp('Page.reload'); await view('home');
  phase = 'library'; await textButton('nav[aria-label="主导航"] button', '材料'); await view('library');
  await until('records', () => evaluate('document.querySelectorAll(".fv-material-card").length===18'));
  assert.equal(await evaluate('document.querySelectorAll(".fv-material-management[open]").length'), 0);
  assert.equal(await evaluate('document.querySelector(".fv-library-navigation").open'), false); await noOverflow(); await shot('01-library-390');
  await textButton('.fv-library-kind button', '文章'); await search('Practice');
  await tap('[data-open-book="personal-qa-reader-target"]'); await view('reader');
  const expectedOrigin = await evaluate('document.querySelector("[data-reader-back]").textContent.trim()'); assert.equal(expectedOrigin, '材料库');
  assert.equal(await evaluate('document.querySelectorAll(".readerDocumentHeader h1").length'), 1);
  assert.equal(await evaluate('document.querySelectorAll(".readerPanel .personalReadingPart")[0].textContent.startsWith("A short walk")'), true);
  assert.equal(await evaluate('document.querySelectorAll(".progressSummary,.chapterCompletion,.tocButton").length'), 0);
  await evaluate('scrollTo(0,0)'); await shot('02-article-390'); checks.push('article has one title, readable paragraphs, and no textbook-only controls');
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".fv-phrase-mark.wordToken")).textDecorationLine.includes("underline")'));
  phase = 'phrase'; await tap('.fv-phrase-mark.wordToken');
  await until('lookup', () => evaluate('Boolean(document.querySelector("[aria-label=单词释义]"))'));
  const lookup = await evaluate('document.querySelector("[aria-label=单词释义]").textContent');
  assert.ok(lookup.includes(phrase.contextMeaning)); assert.ok(lookup.includes(phrase.usageTip)); assert.ok(lookup.includes(phrase.exampleZh));
  await shot('03-phrase-390'); await tap('[aria-label="加入词本"]');
  await until('saved', () => evaluate('JSON.parse(localStorage.getItem("six-sigma-study:vocab:v1")||"[]").some(t=>t.term==="play it by ear")'));
  const saved = await evaluate('JSON.parse(localStorage.getItem("six-sigma-study:vocab:v1")).find(t=>t.term==="play it by ear")');
  assert.equal(saved.sourceText, textEn); assert.equal(textEn.slice(saved.sourceStart, saved.sourceEnd).toLowerCase(), phrase.term);
  await tap('[aria-label="单词释义"] .closeButton'); await until('closed', () => evaluate('!document.querySelector("[aria-label=单词释义]")'));
  checks.push('split paragraphs preserve original phrase offsets, context, bilingual examples and saved source');
  phase = 'questions'; await evaluate('document.querySelector(".personalReadingQuestion").scrollIntoView({block:"center"})');
  assert.equal(await evaluate('document.querySelectorAll(".personalReadingQuestion").length'), 3); await noOverflow(); await shot('04-three-questions-390');
  await back(); assert.equal(await evaluate('document.querySelector("[aria-label=搜索学习材料]").value'), 'Practice');
  assert.equal(await evaluate('[...document.querySelectorAll(".fv-library-kind button")].find(e=>e.getAttribute("aria-pressed")==="true").textContent'), '文章');
  assert.ok(await evaluate('scrollY>1000'), 'return restores scrolled material list');
  assert.equal(await evaluate('document.activeElement.dataset.openBook'), 'personal-qa-reader-target'); checks.push('back restores library query, format, scroll and keyboard focus');
  await search(''); await textButton('.fv-library-kind button', '计划与笔记');
  assert.equal(await evaluate('document.querySelectorAll(".fv-material-card").length'), 2);
  phase = 'plan'; await tap('[data-open-book="personal-qa-reader-plan"]'); await view('reader');
  assert.equal(await evaluate('document.querySelectorAll(".personalReadingBody h2").length'), 4);
  assert.equal(await evaluate('document.querySelectorAll("[aria-label=切换阅读语言],.chapterCompletion,.progressSummary,.tocButton").length'), 0);
  await evaluate('scrollTo(0,0)'); await shot('05-plan-390'); await back();
  phase = 'report'; await tap('[data-open-book="personal-qa-reader-report"]'); await view('reader');
  assert.equal(await evaluate('document.querySelectorAll(".personalReadingBody h2").length'), 3); await evaluate('scrollTo(0,0)'); await shot('06-report-390'); await back(); checks.push('four-week plan and daily report use memo sections with no invented chapter completion');
  phase = 'narrow'; await textButton('.fv-library-kind button', '全部'); await search('Long line'); await tap('[data-open-book="personal-qa-reader-long"]'); await view('reader');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true }); await evaluate('scrollTo(0,0)'); await noOverflow(); await shot('07-long-line-320'); await back();
  await search('no-such-synthetic-material'); assert.equal(await evaluate('document.querySelectorAll(".fv-material-card").length'), 0); await noOverflow(); await shot('08-empty-search-320'); await search('');
  await textButton('.fv-library-scope button', '系统教材');
  phase = 'textbook'; await tap('.fv-book-row'); await view('reader');
  assert.ok(await evaluate('Boolean(document.querySelector(".tocButton"))')); assert.ok(await evaluate('document.querySelectorAll(".readerPanel [data-block-id]").length>0'));
  await tap('[aria-label="打开目录"]'); await until('contents', () => evaluate('Boolean(document.querySelector(".tocPanel"))')); await tap('.tocPanel .closeButton'); await until('contents closed', () => evaluate('!document.querySelector(".tocPanel")')); await back();
  assert.ok(await evaluate('Boolean(document.querySelector(".fv-library-books"))')); checks.push('existing textbooks, contents and book-scope return remain reachable at 320px');
  assert.equal(errors.length, 0, JSON.stringify(errors));
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ ok: true, checks, screenshots, externalFetchesBlocked: await evaluate('window.__qaExternalCalls'), privateCredentialsRead: false }, null, 2));
  console.log(JSON.stringify({ ok: true, checks, screenshots }, null, 2));
} catch (error) { if(cdp)try { const data=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,'failure.png'),Buffer.from(data.data,'base64')); }catch{}; throw new Error(`${phase}: ${error.message}`, { cause: error }); }
finally { ws?.close(); browser?.kill(); await server?.httpServer?.close(); const resolved = path.resolve(profile); if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!path.basename(resolved).startsWith('fly-view-reader-'))throw Error('Unexpected test profile path'); try { fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200}); } catch {} }
