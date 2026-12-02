import assert from 'node:assert/strict';

export async function exerciseReaderInk({ cdp, evaluate, tap, until, shot }) {
  const active = () => evaluate("!!document.querySelector('[data-ink-active=true]')");
  const selected = () => evaluate("window.getSelection()?.toString().trim()");
  const go = async () => { await tap('.readerInkToggle'); await until('armed ink tool', active); };
  const clear = async () => { await evaluate("window.getSelection().removeAllRanges()"); };
  const delay = ms => new Promise(r => setTimeout(r, ms));
  const touch = async (type, points) => cdp('Input.dispatchTouchEvent', { type, touchPoints: points });
  async function draw(points, captureName) {
    await touch('touchStart', [points[0]]);
    for (const point of points.slice(1)) { await touch('touchMove', [point]); await delay(9); }
    if (captureName) { await delay(35); await shot(captureName); }
    await touch('touchEnd', []);
  }
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 });
  await evaluate("document.querySelector('.personalReadingPart').scrollIntoView({block:'center'})");
  const first = await evaluate(`(() => {
    const p=document.querySelector('.personalReadingPart');
    const words=[...p.querySelectorAll('.wordToken')];
    const a=words.find(w=>w.textContent==='short').getBoundingClientRect();
    const b=words.find(w=>w.textContent==='walk').getBoundingClientRect();
    const rect=p.getBoundingClientRect();return {text:p.textContent, left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,
      a:{x:a.left+1,y:a.bottom},b:{x:b.right-1,y:b.bottom}};
  })()`);
  await go(); await draw([first.b, first.a]);
  await until('backward touch underline selects two complete words', async () => await selected() === 'short walk' && !await active());
  assert.equal(await evaluate("!!document.querySelector('.selectionActions')"), true);
  const wrapped = await evaluate(`(()=>{const p=document.querySelector('.personalReadingPart');
    const words=[...p.querySelectorAll('.wordToken')];const boxes=words.map(w=>w.getBoundingClientRect());
    const wrap=boxes.findIndex(b=>b.top>boxes[0].top+10);
    const idx=[wrap-2,wrap-1,wrap,wrap+2];const pts=idx.map((j,i)=>({x:i===1||i===3?boxes[j].right-1:boxes[j].left+1,y:boxes[j].bottom-1}));
    const r=document.createRange();r.setStartBefore(words[idx[0]]);r.setEndAfter(words[idx[3]]);return {pts,text:r.toString()};
  })()`);
  await clear();await go();await draw(wrapped.pts);
  await until('a wrapped underline keeps only the logical span', async()=>await selected()===wrapped.text&&!await active());
  await clear(); await go();
  const cx = (first.left + first.right)/2, cy = (first.top + first.bottom)/2;
  const rx = (first.right - first.left)/2 + 7, ry = (first.bottom - first.top)/2 + 6;
  const circle = Array.from({length:45}, (_, i) => ({ x:cx + rx*Math.cos(i*Math.PI/22), y:cy + ry*Math.sin(i*Math.PI/22) }));
  await draw(circle, '11a-drawing-passage-390');
  await until('circled paragraph matches exact English source', async () => await selected() === first.text && !await active());
  await shot('11-circled-passage-390'); await clear(); await go();
  await touch('touchStart', [{...first.a,id:1}]);
  await touch('touchStart', [{...first.a,id:1}, {...first.b,id:2}]);
  await touch('touchEnd', []); await delay(100);
  assert.equal(await selected(), '', 'multitouch does not commit a selection');
  await evaluate("document.dispatchEvent(new Event('backbutton'))");
  await until('Android Back cancels the tool inside the reader', async () => !await active() && await evaluate("document.querySelector('[data-app-view]')?.dataset.appView==='reader'"));
  await tap('[aria-label="切换阅读语言"]'); await until('Chinese text',()=>evaluate("!!document.querySelector('.sectionBody[lang=zh]')"));
  await evaluate("document.querySelector('.personalReadingPart').scrollIntoView({block:'center'})");
  const chinese=await evaluate(`(()=>{const p=document.querySelector('.personalReadingPart');const walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
    const n=walker.nextNode(),r=document.createRange();r.setStart(n,0);r.setEnd(n,4);const b=r.getBoundingClientRect();
    return {text:n.textContent.slice(0,4),a:{x:b.left+1,y:b.bottom-2},b:{x:b.right-1,y:b.bottom-2}}})()`);
  await go();await draw([chinese.a,chinese.b]);
  await until('Chinese character range',async()=>await selected()===chinese.text);
  await clear();await tap('[aria-label="切换阅读语言"]');await until('English text',()=>evaluate("!!document.querySelector('.sectionBody[lang=en]')"));
  await until('English reader ready for a pan',()=>evaluate("!document.documentElement.dataset.transitionKind && !document.querySelector('.selectionActions')"));
  const point=await evaluate(`(()=>{const x=innerWidth/2;for(let y=innerHeight*.74;y>innerHeight*.4;y-=8){
    if(document.elementFromPoint(x,y)?.closest('.sectionBody'))return {x,y,start:scrollY,dir:document.documentElement.scrollHeight-innerHeight-scrollY>180?-1:1}
  }throw Error('No visible passage to scroll')})()`);
  await touch('touchStart',[{x:point.x,y:point.y}]);
  for(let i=1;i<=5;i++){await touch('touchMove',[{x:point.x,y:point.y+i*20*point.dir}]);await delay(34);}
  await delay(160);await touch('touchEnd',[]);await delay(800);
  const finalY=await evaluate('scrollY');
  assert.ok((finalY-point.start)*-point.dir>40,`Text pan must stay put after language restoration; initial ${point.start}, final ${finalY}`);
  assert.equal(await active(),false);assert.equal(await selected(),'');
  await evaluate('scrollTo(0,0)');await cdp('Emulation.setTouchEmulationEnabled',{enabled:false});
}
