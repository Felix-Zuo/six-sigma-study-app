import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['apps/reader/src/lib/savedMeaning.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { savedAiMeaning, matchesSavedContext, savedPhraseAtOffset, contextWithSavedMeaning } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const sourceText = 'We made the cut. Please cut the ribbon.';
const start = sourceText.indexOf('the cut');
const term = { bookId: 'book-1', blockId: 'block-1', term: 'the cut', entryKind: 'phrase', sourceType: 'manual', sourceText,
  sourceStart: start, sourceEnd: start + 7, exampleText: sourceText, aiContextMeaning: '入选所需的标准', aiTranslation: '我们入选了。' };
const anchor = { bookId: term.bookId, blockId: term.blockId, sourceText, sourceStart: start + 4, sourceEnd: start + 7 };
const hit = savedPhraseAtOffset([term], anchor);
assert.equal(hit?.term, term);
assert.deepEqual([hit.start, hit.end], [start, start + 7]);
assert.equal(savedAiMeaning(term), '入选所需的标准');
assert.equal(contextWithSavedMeaning({ exampleText: sourceText }, term).exampleText, 'We made the cut.');
assert.equal(contextWithSavedMeaning({}, term).exampleTranslation, '我们入选了。');
assert.equal(matchesSavedContext(term, { ...anchor, sourceStart: sourceText.lastIndexOf('cut'), sourceEnd: sourceText.lastIndexOf('cut') + 3 }), false);
assert.equal(matchesSavedContext(term, { ...anchor, bookId: 'book-2' }), false);
assert.equal(matchesSavedContext(term, { ...anchor, blockId: 'block-2' }), false);
assert.equal(matchesSavedContext(term, { ...anchor, questionId: 'q-1' }), false);
const edited = 'Earlier in the day. ' + sourceText;
assert.equal(matchesSavedContext(term, { ...anchor, sourceText: edited, sourceStart: edited.indexOf('the cut'), sourceEnd: edited.indexOf('the cut') + 7 }), true);
assert.equal(savedAiMeaning({ contextMeaning: '已确认', contextCorrectionId: 'old-import' }), '已确认');
assert.equal(savedAiMeaning({ contextMeaning: '暂无可靠语境义' }), undefined);
console.log('PASS: saved AI meanings are anchored to a source sentence; review supplements and older accepted records reopen.');
