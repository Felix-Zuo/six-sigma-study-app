import assert from 'node:assert/strict';

/** Runs in the isolated article used by qa-reader-experience. */
export async function exerciseFavoritePassages({ evaluate, tap, textButton, until, view, shot, cdp }) {
  const favoriteKey = 'six-sigma-study:favorites:v1';
  const line = 'We can leave some time free and decide what feels right.';
  const containsLine = `[...document.querySelectorAll('.passage-card')].filter(card=>card.querySelector('blockquote')?.textContent===${JSON.stringify(line)})`;
  const select = async (partPrefix, exact) => {
    await evaluate(`(()=>{const p=[...document.querySelectorAll('.personalReadingPart')].find(p=>p.textContent.startsWith(${JSON.stringify(partPrefix)}));
      p.scrollIntoView({block:'center'});const text=p.textContent, start=text.indexOf(${JSON.stringify(exact)});
      if(start<0)throw Error('Missing text');
      const walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT),r=document.createRange();let offset=0,n,started=false;
      while(n=walker.nextNode()){let end=offset+n.length;if(!started&&start<end){r.setStart(n,start-offset);started=true}
        if(started&&start+${exact.length}<=end){r.setEnd(n,start+${exact.length}-offset);break}offset=end}
      const s=getSelection();s.removeAllRanges();s.addRange(r);})()`);
    await until('selection toolbar',()=>evaluate("!!document.querySelector('.passage-favorite')"));
  };
  const favorite = async () => {
    await tap('.passage-favorite');
    await until('saved without leaving the reader',()=>evaluate("!document.querySelector('.passage-actions')&&!!document.querySelector('.readerPanel')"));
  };
  const stored = () => evaluate(`JSON.parse(localStorage.getItem('${favoriteKey}') || '[]').filter(x=>x.quote?.text===${JSON.stringify(line)})`);
  await select('A small change 3',line); await shot('14-select-sentence'); await favorite();
  const first = (await stored())[0];
  assert.equal(first.quote.text,line);
  const expected = await evaluate("Number([...document.querySelectorAll('.personalReadingPart')].find(p=>p.textContent.startsWith('A small change 3')).dataset.readingPart)");
  assert.equal(first.quote.segments[0].start,expected+'A small change 3 can be useful. '.length);
  await select('A small change 3',line); await favorite(); assert.equal((await stored()).length,1);
  await select('A small change 5',line); await favorite(); assert.equal((await stored()).length,2);
  await select('A small change 5','time free');
  await tap('[aria-label="扩选整句"]');
  await until('sentence expansion',()=>evaluate(`getSelection().toString().trim()===${JSON.stringify(line)}`));
  await tap('[aria-label="扩选整段"]');
  await until('paragraph expansion',()=>evaluate("getSelection().toString().startsWith('A small change 5') && getSelection().toString().endsWith('another idea.')"));
  await tap('[aria-label="取消选区"]');
  await cdp('Page.reload'); await view('home');
  await textButton('.desk-tools button','收藏');await view('favorites');
  await until('both precise bookmarks',()=>evaluate(containsLine+".length===2"));
  await shot('15-saved-sentences');
  await tap('.passage-card:first-child .favorite-return');await view('reader');
  await until('repeated sentence located in its actual paragraph',()=>evaluate("Array.from(CSS.highlights.get('fly-quote-return')||[]).some(r=>r.startContainer.parentElement.closest('[data-reading-part]')?.textContent.startsWith('A small change 5'))"));
  await tap('[data-reader-back]');await view('favorites');
  await tap('.passage-card:first-child .favorite-remove');
  assert.equal((await stored()).length,1);
}
