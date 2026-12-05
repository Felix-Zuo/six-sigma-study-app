import assert from 'node:assert/strict';

export async function exerciseMaterialEntry({ evaluate, tap, textButton, until, view, cdp, shot }) {
  const source = ['# Sample · The late train', ...Array.from({ length: 24 }, (_, index) =>
    'At station ' + (index + 1) + ', I watched the street lights flicker. We could wait for the next train or walk along the river.')].join('\n\n');
  const translation = '测试材料的整篇译文。我们可以等下一班火车，也可以沿河散步。';
  async function choose(label, name, content) {
    await evaluate(`(()=>{const field=document.querySelector('input[aria-label="'+${JSON.stringify(label)}+'"]');const transfer=new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(content)}],${JSON.stringify(name)},{type:'text/plain'}));
      field.files=transfer.files;field.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  }
  await cdp('Page.reload'); await view('home');
  await textButton('nav[aria-label="主导航"] button','材料'); await view('library');
  await tap('button[aria-label="添加材料"]');
  await until('material title focused', () => evaluate("document.activeElement===document.querySelector('.material-editor input:not([type=file])')"));
  const contrast = await evaluate(`(()=> {
    const rgb = value => value.match(/[0-9.]+/g).map(Number).slice(0,3).map(x => x / 255)
      .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    const luminance = style => rgb(style).reduce((sum,v,i)=>sum + v * [.2126,.7152,.0722][i], 0);
    return ['.material-editor header p','.material-editor label','.material-editor footer .fv-primary'].map(sel => {
      const el=document.querySelector(sel); let parent=el;
      while (parent && getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)') parent=parent.parentElement;
      const fg=luminance(getComputedStyle(el).color),bg=luminance(getComputedStyle(parent).backgroundColor);
      return { sel, ratio:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05) };
    });
  })()`);
  for (const item of contrast) assert.ok(item.ratio>=4.5, item.sel + ' contrast ' + item.ratio);
  await choose('原文文件','unreadable.bin','test');
  await until('bad file feedback', () => evaluate("document.querySelector('.material-editor [role=alert]')?.textContent.includes('UTF-8')"));
  await choose('原文文件','english.md',source);
  await until('imported text', () => evaluate("document.querySelector('#material-source-en')?.value.startsWith('# Sample')"));
  assert.equal(await evaluate("document.querySelector('.material-editor input').value"),'Sample · The late train');
  await choose('译文文件','translation.txt',translation);
  await until('whole translation imported', () => evaluate(`document.querySelector('#material-source-zh').value===${JSON.stringify(translation)}`));
  await shot('16-import-bilingual');
  await textButton('.material-editor footer button','保存并阅读'); await view('reader');
  await until('correct newly saved article', () => evaluate("document.querySelector('.readerDocumentHeader h1')?.textContent==='Sample · The late train'"));
  const book = await evaluate("document.querySelector('[data-app-view=reader]').dataset.bookId");
  await tap('[aria-label="切换阅读语言"]');
  await until('full imported translation', () => evaluate(`document.querySelector('.sectionBody')?.lang==='zh' && document.querySelector('.personalReadingBody')?.textContent.includes(${JSON.stringify(translation)}) && !document.documentElement.dataset.transitionKind`));
  await tap('[aria-label="切换阅读语言"]');
  await until('English after translation', () => evaluate("document.querySelector('.sectionBody')?.lang==='en' && !document.documentElement.dataset.transitionKind"));
  await cdp('Input.dispatchMouseEvent',{type:'mouseWheel',x:160,y:450,deltaX:0,deltaY:1500});
  const key = 'six-sigma-study:reader-position:v1';
  const position = `JSON.parse(localStorage.getItem('${key}') || '{}').positions?.[${JSON.stringify(book)}]`;
  await until('advanced reading position', () => evaluate(`(${position}?.partStart??0)>500`));
  const anchor = await evaluate(`${position}.partStart`);
  await cdp('Page.reload'); await view('home');
  await until('continue shows imported article', () => evaluate("document.querySelector('.reading-return')?.textContent.includes('The late train')"));
  await tap('.reading-return'); await view('reader');
  await until('exact anchor in resumed viewport', () => evaluate(`(()=>{const r=document.querySelector('[data-reading-part="${anchor}"]')?.getBoundingClientRect();return r && r.bottom>0 && r.top<innerHeight;})()`));
  await cdp('Emulation.setDeviceMetricsOverride',{width:1200,height:800,deviceScaleFactor:1,mobile:false});
  await evaluate("document.querySelector('.readerPanel .wordToken[role=button]').focus()");
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  const word = await evaluate("document.activeElement.getAttribute('aria-label')");
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until('keyboard lookup',()=>evaluate("!!document.querySelector('[aria-label=单词释义]')"));
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until('word focus restores',()=>evaluate(`!document.querySelector('[aria-label=单词释义]') && document.activeElement?.getAttribute('aria-label')===${JSON.stringify(word)}`));
  await cdp('Emulation.setDeviceMetricsOverride',{width:320,height:720,deviceScaleFactor:1,mobile:true});
  const normalSize = await evaluate("parseFloat(getComputedStyle(document.querySelector('p.personalReadingPart')).fontSize)");
  await evaluate("document.documentElement.style.fontSize='200%'");
  const largeSize = await evaluate("parseFloat(getComputedStyle(document.querySelector('p.personalReadingPart')).fontSize)");
  assert.ok(largeSize >= 1.99 * normalSize);
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
  await shot('17-large-text');
  await evaluate("document.documentElement.style.removeProperty('font-size')");
}
