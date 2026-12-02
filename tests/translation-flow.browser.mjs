import assert from "node:assert/strict";

/** Exercises the actual reading dialogs in an isolated browser; provider calls are synthetic. */
export async function exerciseTranslationFlow({evaluate, cdp, until, view, shot}) {
  const materials = [
    { id:"qa-translation-whole", title:"QA supplied sentence", textEn:"A bell rang at noon.", textZh:"正午时钟响了。" },
    { id:"qa-translation-context", title:"QA contextual bank", textEn:"The bank approved our loan.\n\nA bird stood on the bank beside the river.", textZh:"一份未标注逐句对应关系的中文全文。" },
    { id:"qa-translation-plain", title:"QA original only", textEn:"She took the scenic route.\n\nWe left at dawn.", textZh:"" }
  ].map(m => ({category:"general",kind:"article",summary:"Isolated regression fixture",terms:[],createdAt:"2026-12-01T00:00:00Z",updatedAt:"2026-12-01T00:00:00Z",revision:1,source:"desktop",...m}));
  const check = (name, expression) => until(name, () => evaluate(expression));
  const btn = (scope, label) => evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(scope)}+' button')].find(e=>e.textContent.trim()===${JSON.stringify(label)});if(!b)throw Error('Missing button: '+${JSON.stringify(label)});b.click()})()`);
  const close = async () => {await evaluate("document.querySelector('[role=dialog] .closeButton').click()");await check("closed","!document.querySelector('[role=dialog]')");};
  const open = async id => {
    if(await evaluate("!!document.querySelector('[data-reader-back]')")){await evaluate("document.querySelector('[data-reader-back]').click()");await view("library");}
    if(!(await evaluate("document.querySelector('[data-app-view]')?.dataset.appView==='library'"))){await btn('nav[aria-label=主导航]','材料');await view('library');}
    const selector='[data-open-book="personal-'+id+'"]';
    await check("material "+id,`!!document.querySelector(${JSON.stringify(selector)})`);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await view("reader");
    await check("reader","!!document.querySelector('.personalReadingPart')");
  };
  const select = async (paragraph, phrase="") => {
    await evaluate(`(()=>{const p=document.querySelectorAll('p.personalReadingPart')[${paragraph}],r=document.createRange();if(!p)throw Error('paragraph missing');r.selectNodeContents(p);
      if(${JSON.stringify(phrase)}){const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);let n,a=0;const from=p.textContent.indexOf(${JSON.stringify(phrase)}),to=from+${phrase.length};while(n=w.nextNode()){const b=a+n.length;if(from>=a&&from<b)r.setStart(n,from-a);if(to>a&&to<=b){r.setEnd(n,to-a);break}a=b}}
      const s=getSelection();s.removeAllRanges();s.addRange(r);})()`);
    await check("selection","!!document.querySelector('.passage-actions')");
  };
  const word = async paragraph => {await evaluate(`[...document.querySelectorAll('p.personalReadingPart')[${paragraph}].querySelectorAll('.wordToken')].find(e=>e.textContent.toLowerCase()==='bank').click()`);await check("word","!!document.querySelector('[aria-label=单词释义]')");};
  const copy = () => evaluate("document.querySelector('[role=dialog]').innerText");
  const setValue = (selector,value) => evaluate(`(()=>{const i=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(i.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await evaluate(`new Promise((resolve,reject)=>{const r=indexedDB.open('fly-view-personal-library');r.onsuccess=()=>{const db=r.result,tx=db.transaction('materials','readwrite');for(const material of ${JSON.stringify(materials)})tx.objectStore('materials').put({material,id:material.id,baseRevision:1,dirty:false});tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>reject(tx.error)}})`);
  await cdp('Page.reload');await view('home');
  await open(materials[0].id);await select(0);await btn('.passage-actions','查看翻译');await check("supplied","document.querySelector('.supplied-translation')?.innerText.includes('正午时钟响了')");
  assert.ok(!(await copy()).includes('需要个人 DeepSeek API Key'));
  await btn('.supplied-translation','修订选段译文');await setValue('.meaning-editor textarea','到了中午，钟声响起。');await btn('.meaning-editor','保存修订');
  await close(); await select(0);await btn('.passage-actions','查看翻译');await check("reopened manual","document.querySelector('.supplied-translation')?.innerText.includes('到了中午，钟声响起。')");await close();
  await open(materials[1].id);await word(0);assert.ok(!(await copy()).includes(materials[1].textZh));await btn('.aiLookupAction','配置 DeepSeek 后核验');
  await check("missing key","document.querySelector('.aiCorrectionCard.error')?.innerText.includes('配置')");await btn('.aiCorrectionCard.error','前往“我的”配置');await view('settings');
  await setValue('.apiKeyField input','synthetic-session-translation-key');await btn('.aiSettingsActions','安全保存');await check("configured","document.querySelector('.settingsTitleRow')?.textContent.includes('已配置')");
  await evaluate(`(()=>{window.__learnMock={requests:[],mode:'ok',cancelled:0};const m=window.__learnMock,real=fetch.bind(window),timer=setTimeout.bind(window);
    window.setTimeout=(cb,ms,...args)=>timer(cb,m.mode==='timeout'&&ms===60000?40:ms,...args);
    window.fetch=async(raw,init)=>{if(!String(raw).includes('api.deepseek.com'))return real(raw,init);const body=JSON.parse(init.body),u=JSON.parse(body.messages[1].content),name=body.tool_choice.function.name;m.requests.push(u);
      const mode=m.mode;if(mode==='fail')return new Response('{}',{status:503});
      if(mode==='slow')await new Promise(r=>timer(r,500));
      if(mode==='timeout')await new Promise((res,rej)=>init.signal.addEventListener('abort',()=>{m.cancelled++;rej(new Error('mock deadline'))},{once:true}));
      const result=name==='submit_context_correction'?{detectedPhrase:u.surface,lemma:u.surface.toLowerCase(),partOfSpeech:'noun',phrasePattern:u.surface,contextMeaningZh:u.currentSentenceEn.includes('loan')?'贷款银行':'河岸',sentenceTranslationZh:'这是一句用于模拟测试的译文。',explanationZh:'只适用于选中句。',alternativesZh:[],confidence:'high'}:
      {translationZh:'模拟选段翻译',explanationZh:'表达解释',plainEnglish:'A simple explanation.',terms:[],grammarZh:'无',confidence:'high'};
      return new Response(JSON.stringify({model:'synthetic-provider',choices:[{message:{tool_calls:[{function:{name,arguments:JSON.stringify(result)}}]}}],usage:{prompt_tokens:8,completion_tokens:6}}),{status:200})}})()`);
  await open(materials[1].id);await word(0);await evaluate("window.__learnMock.mode='slow'");await btn('.aiLookupAction','AI 核验当前语境');await check("pending first","!!document.querySelector('.aiCorrectionCard.checking')");await close();await word(1);
  await evaluate("window.__learnMock.mode='fail'");await btn('.aiLookupAction','AI 核验当前语境');await check("failed","!!document.querySelector('.aiCorrectionCard.error')");
  assert.ok((await copy()).includes("beside the river"));assert.ok(!(await copy()).includes("贷款银行"));
  await evaluate("window.__learnMock.mode='timeout'");await btn('.aiCorrectionCard.error','重试核验');await check("timeout","document.querySelector('.aiCorrectionCard.error')?.innerText.includes('超时')");
  await evaluate("window.__learnMock.mode='ok'");await btn('.aiCorrectionCard.error','重试核验');await check("river sense","document.querySelector('[aria-label=AI语境修订建议],.aiCorrectionActions')!==null");
  await btn('.aiCorrectionActions','采用本次修订');await check("accepted river","document.querySelector('.dictionaryTranslation')?.textContent==='河岸'");await evaluate("document.querySelector('[aria-label=加入词本]').click()");await close();
  await word(0);await btn('.aiLookupAction','AI 核验当前语境');await check("financial sense","document.querySelector('.aiCorrectionActions')!==null");await btn('.aiCorrectionActions','采用本次修订');
  await check("financial","document.querySelector('.dictionaryTranslation')?.textContent==='贷款银行'");await evaluate("document.querySelector('[aria-label=加入词本]').click()");
  await btn('.dictionaryCard','修订本句词义');await setValue('.meaning-editor textarea','审批贷款的那家银行');await btn('.meaning-editor','保存修订');await close();await word(0);await check("manual wins","document.querySelector('.dictionaryTranslation')?.textContent==='审批贷款的那家银行'");await shot('translation-user-context');await close();
  await open(materials[2].id);await select(0,"scenic route");await btn('.passage-actions','加入词本');await close();await select(0,"scenic route");await btn('.passage-actions','加入词本');await close();
  await select(0);await btn('.passage-actions','查看翻译');await check("plain selection AI","document.querySelector('.aiAnswerLead')?.innerText.includes('模拟选段翻译')");
  await close();const sent=await evaluate("window.__learnMock.requests.length");await select(0);await btn('.passage-actions','查看翻译');await check("cached lookup","document.querySelector('.aiAnswerLead')?.innerText.includes('模拟选段翻译')");
  assert.equal(await evaluate("window.__learnMock.requests.length"),sent); assert.ok(await evaluate("window.__learnMock.cancelled>0"));await close();
  const terms=await evaluate("JSON.parse(localStorage.getItem('six-sigma-study:vocab:v1'))");
  assert.equal(terms.filter(t=>t.term.toLowerCase()==='bank').length,2);assert.equal(terms.filter(t=>t.term.toLowerCase()==='scenic route').length,1);
  assert.equal(terms.find(t=>t.userMeaning)?.userMeaning,'审批贷款的那家银行');
  assert.ok(await evaluate("window.__learnMock.requests.filter(x=>x.surface==='bank').every(x=>x.currentSentenceEn.split('.').length<=2 && !x.currentSentenceZh.includes('未标注'))"));
}
