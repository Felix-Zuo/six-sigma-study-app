import assert from 'node:assert/strict';

// Probe pixels through the same Chromium renderer that lays out the text. A
// CSS declaration alone cannot prove that spaces or custom highlights paint.
async function checkInk(cdp, evaluate, regions) {
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const painted = await evaluate(`(async()=>{
    const img = new Image(); img.src = 'data:image/png;base64,${shot.data}'; await img.decode();
    const cvs = document.createElement('canvas'); cvs.width=img.width; cvs.height=img.height;
    const ctx=cvs.getContext('2d'); ctx.drawImage(img,0,0);
    return ${JSON.stringify(regions)}.map(r=>{
      const left=Math.ceil(r.left+1), width=Math.max(1,Math.floor(r.right-1)-left);
      const pixels=ctx.getImageData(left,Math.floor(r.bottom)-12,width,23).data;
      for(let y=0;y<23;y++){
        let n=0; for(let x=0;x<width;x++){const i=4*(y*width+x);
          if(pixels[i]-pixels[i+1]>65 && pixels[i+2]-pixels[i+1]>45) n++;
        } if(n>=width*.97)return true;
      }
      return false;
    });
  })()`);
  assert.deepEqual(painted, regions.map(() => true), 'underline is continuous across each probe');
}

export async function exerciseReaderUnderlines({ cdp, evaluate, tap, until, shot }) {
  const info = await evaluate(`(()=>{
    const el=document.querySelector('.fv-phrase-mark');el.scrollIntoView({block:'center'});
    el.style.textDecorationColor='#e000be';
    return { role:el.getAttribute('role'), text:el.textContent, childControls:el.querySelectorAll('[role=button]').length,
      words:[...el.querySelectorAll('[data-source-start]')].map(n=>n.textContent),
      spaces:[...el.childNodes].filter(n=>n.nodeType===3 && n.textContent.trim()==='').map(n=>{
        const r=document.createRange();r.selectNodeContents(n);return r.getBoundingClientRect().toJSON();
      }).filter(r=>r.width>2) };
  })()`);
  assert.equal(info.role, 'button'); assert.equal(info.childControls, 0); assert.equal(info.text, 'play it by ear');
  assert.deepEqual(info.words, ['play','it','by','ear']); assert.ok(info.spaces.length >= 2);
  await checkInk(cdp, evaluate, info.spaces);
  await evaluate("document.querySelector('.fv-phrase-mark').style.removeProperty('text-decoration-color')");
  const gap = info.spaces[0], point = { x:(gap.left+gap.right)/2, y:(gap.top+gap.bottom)/2 };
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  await until('tap the space between words',()=>evaluate("document.querySelector('[aria-label=单词释义] h2')?.textContent.trim()==='play it by ear'"));
  await tap('[aria-label=单词释义] .closeButton');

  const saveFragment = async () => {
    await evaluate(`(()=>{const p=document.querySelector('.personalReadingPart');p.scrollIntoView({block:'center'});
      const r = document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);})()`);
    await until('selection actions',()=>evaluate("!!document.querySelector('.passage-favorite')"));
    await tap('.passage-favorite');
  };
  await saveFragment();
  await until('durable native underline',()=>evaluate("CSS.highlights.get('fly-saved-passages')?.size>0"));
  // Select a line entirely inside the saved paragraph. Its width covers words
  // and inter-word spaces, not just one glyph or an isolated colored dot.
  const nativeProbe = await evaluate(`(()=>{
    const p=document.querySelector('.personalReadingPart');p.scrollIntoView({block:'center'});
    document.querySelector('.readerPanel').style.setProperty('--passage-ink','#e000be');
    const word=p.querySelector('[data-source-start]'), neighbour=word.nextElementSibling;
    const a=word.getBoundingClientRect(), b=neighbour.getBoundingClientRect();return {left:a.left,right:b.right,bottom:a.bottom};
  })()`);
  await checkInk(cdp,evaluate,[nativeProbe]);
  await evaluate("document.querySelector('.readerPanel').style.removeProperty('--passage-ink')");
  await shot('13-native-saved-underlines-390');
  await tap('[aria-label="切换阅读语言"]');
  await until('no English underline on translation',()=>evaluate("!!document.querySelector('.sectionBody[lang=zh]') && !CSS.highlights.has('fly-saved-passages')"));
  await evaluate("window.__originalHighlight=window.Highlight;window.Highlight=undefined");
  await saveFragment();
  await until('Chinese fallback with no hit interception',()=>evaluate("document.querySelectorAll('.savedPassageLines i').length>0 && getComputedStyle(document.querySelector('.savedPassageLines')).pointerEvents==='none'"));
  await tap('[aria-label="打开阅读工具"]');
  await evaluate("Array.from(document.querySelectorAll('#reader-tools button')).find(b=>b.textContent==='深色').click()");
  if (!await evaluate("!!document.querySelector('#reader-tools')")) await tap('[aria-label="打开阅读工具"]');
  await tap('[aria-label="放大正文字号"]');
  if (await evaluate("!!document.querySelector('#reader-tools')")) await tap('[aria-label="打开阅读工具"]');
  await until('dark underlying ink with larger Chinese type',()=>evaluate("document.querySelector('.appShell').dataset.theme==='dark' && getComputedStyle(document.querySelector('.savedPassageLines i')).backgroundColor==='rgb(230, 180, 126)'"));
  await shot('15-dark-chinese-underlines-390');
  await tap('[aria-label="打开阅读工具"]');
  await tap('[aria-label="缩小正文字号"]');
  if (!await evaluate("!!document.querySelector('#reader-tools')")) await tap('[aria-label="打开阅读工具"]');
  await evaluate("Array.from(document.querySelectorAll('#reader-tools button')).find(b=>b.textContent==='亮色').click()");
  if (await evaluate("!!document.querySelector('#reader-tools')")) await tap('[aria-label="打开阅读工具"]');
  await cdp('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:1,mobile:true});
  await tap('[aria-label="切换阅读语言"]');
  await until('English fallback restored',()=>evaluate("!!document.querySelector('.sectionBody[lang=en]') && document.querySelectorAll('.savedPassageLines i').length>=2"));
  // Complete font reflow and language-position restoration before measuring
  // viewport pixels. The ink and probe must use the same scroll position.
  await evaluate("document.fonts.ready.then(()=>new Promise(resolve=>setTimeout(resolve,800)))");
  const fallbackProbe=await evaluate(`(()=>{
    const p=document.querySelector('.personalReadingPart');p.scrollIntoView({block:'center'});
    document.querySelector('.readerPanel').style.setProperty('--passage-ink','#e000be');
    return [...document.querySelectorAll('.savedPassageLines i')].map(i=>i.getBoundingClientRect().toJSON()).filter(r=>r.width>100&&r.top>100&&r.bottom<innerHeight-40).slice(0,2);
  })()`);
  assert.ok(fallbackProbe.length);await checkInk(cdp,evaluate,fallbackProbe);
  await evaluate("document.querySelector('.readerPanel').style.removeProperty('--passage-ink')");
  await shot('14-fallback-saved-underlines-320');
  await evaluate("window.Highlight=window.__originalHighlight;delete window.__originalHighlight");
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate('scrollTo(0,0)');
}
