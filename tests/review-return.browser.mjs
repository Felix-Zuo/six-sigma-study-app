import assert from "node:assert/strict";

/** A synthetic article exercises the whole-card -> original -> same card return path. */
export async function exerciseReviewReturn({ evaluate, waitFor, cdp, startReadyReview, capture }) {
  const middle = Array.from({ length: 9 }, (_, i) => `At stop ${i+1}, we walked along a winding path and listened to the birds.`);
  const text = ["The bank closes at five.", ...middle, "We sat on the bank and watched the river."].join("\n\n");
  const stamp = new Date(Date.now() - 60_000).toISOString();
  const material = { id: "qa-review-bank", category: "general", kind: "article", title: "Review test · Two meanings of bank",
    textEn: text, textZh: "银行五点关门。\n\n我们沿路散步，听鸟鸣，最后坐在河岸边看水。", terms: [], summary: "", source: "desktop", revision: 1, createdAt: stamp, updatedAt: stamp };
  const bookId = "personal-" + material.id;
  const sectionId = bookId + "-ch01-s01";
  const bankTerm = (id, start, meaning) => ({
    id, term: "bank", dictionaryMeaning: "银行；岸", entryKind: "word", userMeaning: meaning,
    bookId, bookTitle: material.title, sourceBookId: bookId, sectionId, blockId: sectionId + "-en-body",
    chapter: 1, page: 1, sourceText: text, sourceStart: start, sourceEnd: start + 4, sourceType: "manual",
    savedAt: stamp, nextReviewAt: stamp, status: "new", reviewCount: 0, correctStreak: 0
  });
  const terms = [bankTerm("qa-river", text.lastIndexOf("bank"), "河岸（水边）"), bankTerm("qa-finance", text.indexOf("bank"), "办理存款的银行")];
  await evaluate(`(async()=>{
    await new Promise((resolve,reject)=>{const r=indexedDB.open("fly-view-personal-library");r.onsuccess=()=>{const db=r.result;const t=db.transaction("materials","readwrite");const m=${JSON.stringify(material)};
      t.objectStore("materials").put({id:m.id,material:m,dirty:false,baseRevision:1}); t.oncomplete=()=>{db.close();resolve()};t.onerror=()=>reject(t.error)};});
    localStorage.setItem("six-sigma-study:vocab:v1",${JSON.stringify(JSON.stringify(terms))}); localStorage.removeItem("six-sigma-study:daily-streak:v1");localStorage.removeItem("six-sigma-study:review-session:v1");
  })()`);
  await cdp.send("Page.reload");
  await waitFor("home after review fixture",()=>evaluate(`document.querySelector('[data-app-view]')?.dataset.appView==='home'`));
  await evaluate(`document.querySelector('nav button[aria-label*="复习"]')?.click() || Array.from(document.querySelectorAll(".mainNavItem")).find(e=>e.textContent.includes("复习"))?.click()`);
  await startReadyReview("two-context vocabulary");
  await waitFor("river prompt",()=>evaluate(`document.querySelector(".flashRecallContext")?.textContent.includes("watched the river")`));
  assert.equal(await evaluate(`/河岸|办理存款/.test(document.querySelector(".flashReviewPanel").textContent)`),false);
  await cdp.send("Emulation.setDeviceMetricsOverride",{width:320,height:765,deviceScaleFactor:1,mobile:true});
  await evaluate(`document.documentElement.style.fontSize="150%";document.querySelector(".flashUnknownAction").focus()`);
  await cdp.send("Page.bringToFront");
  await cdp.send("Emulation.setFocusEmulationEnabled",{enabled:true});
  for (const type of ["rawKeyDown","char","keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent",{type,key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13,...(type==="char"?{text:"\r"}:{})});
  }
  await waitFor("own corrected answer",()=>evaluate(`document.querySelector(".flashDictionarySummary .dictionaryTranslation")?.textContent==="河岸（水边）"`));
  assert.equal(await evaluate(`document.documentElement.scrollWidth<=document.documentElement.clientWidth+1`),true);
  await evaluate(`document.querySelector(".flashReturnSource").click()`);
  await waitFor("precise original second occurrence",()=>evaluate(`Array.from(CSS.highlights.get("fly-quote-return") || []).some(r=>r.toString()==="bank" && r.startContainer.parentElement.closest("[data-reading-part]")?.textContent.includes("watched the river"))`));
  await waitFor("transition settled before changing language",()=>evaluate(`!document.documentElement.dataset.transitionKind`));
  await evaluate(`window.scrollTo({top:0,behavior:"instant"});document.querySelector('[aria-label="切换阅读语言"]').click()`);
  await waitFor("translated view",()=>evaluate(`document.querySelector('.modeButton')?.textContent.includes('看英文')`));
  await evaluate(`document.querySelector("[data-reader-back]").click()`);
  await waitFor("same reviewed answer",()=>evaluate(`document.querySelector(".flashDictionarySummary .dictionaryTranslation")?.textContent==="河岸（水边）"`));
  await evaluate(`document.querySelector(".flashReturnSource").click()`);
  await waitFor("English source reopened",()=>evaluate(`Array.from(CSS.highlights.get("fly-quote-return")||[]).some(r=>r.toString()==="bank")`));
  await evaluate(`new Promise(resolve=>setTimeout(resolve,1000))`);
  assert.equal(await evaluate(`Array.from(CSS.highlights.get("fly-quote-return")||[]).some(r=>{const box=r.getBoundingClientRect();return r.startContainer.parentElement.closest("[data-reading-part]")?.textContent.includes("watched the river") && box.top>=0 && box.bottom<=innerHeight})`),true);
  await evaluate(`document.querySelector("[data-reader-back]").click()`);
  await waitFor("corrected answer after quick return",()=>evaluate(`document.querySelector(".flashDictionarySummary .dictionaryTranslation")?.textContent==="河岸（水边）"`));
  await evaluate(`document.querySelector(".flashRatingActions button:last-child").click()`);
  await evaluate(`document.querySelector(".flashConfirmRating").click()`);
  await waitFor("bank sense prompt",()=>evaluate(`document.querySelector(".flashRecallContext")?.textContent.includes("closes at five")`));
  await evaluate(`document.querySelector(".flashUnknownAction").click()`);
  await waitFor("second context answer",()=>evaluate(`document.querySelector(".flashDictionarySummary .dictionaryTranslation")?.textContent==="办理存款的银行"`));
  await evaluate(`document.querySelector(".flashRatingActions button:last-child").click()`);
  await evaluate(`document.querySelector(".flashConfirmRating").click()`);
  await waitFor("two-context session complete",()=>evaluate(`Boolean(document.querySelector(".flashCompleteState"))`));
  const rows = await evaluate(`JSON.parse(localStorage.getItem("six-sigma-study:vocab:v1"))`);
  assert.equal(rows.every(row=>row.reviewCount===1&&row.reviewHistory.length===1&&row.status==="learning"&&Date.parse(row.nextReviewAt)>Date.now()),true);
  return {ok:true, screenshot:await capture("09-completed-at-320"), keyboardReveal:true, textScale:"150%", exactSecondOccurrence:true, stableAfterLanguageChange:true, singleAnswerNotMastered:true};
}
