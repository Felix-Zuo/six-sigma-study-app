import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runPreparation, runDryPreparation, qualitySummary, writingTarget, planLocalRepair, validateDate, validateDraft, shanghaiDate, scheduledReadingDate, getGithubOidc, requestWorkflowReading, localInferenceBody, normalizeLocalDraft, generateValidatedDraft, readLocalCompletion, safeFailure, WORKFLOW_ENDPOINT } from './fly-reading-workflow.mjs';
import { downloadVerified, childEnvironment } from './fly-reading-runtime.mjs';

const checks = [], test = async (name, run) => { await run(); checks.push(name); };
await test('evening automation prepares the next Shanghai morning; delayed runs repair the current day', async () => {
  const late = new Date('2026-12-31T18:00:00+08:00');
  assert.equal(scheduledReadingDate(late, true), '2027-01-01');
  assert.equal(scheduledReadingDate(late, false), '2026-12-31');
  assert.equal(scheduledReadingDate(new Date('2027-01-01T03:30:00+08:00'), true), '2027-01-01');
  const workflow = await fs.readFile(new URL('../.github/workflows/fly-reading.yml', import.meta.url), 'utf8');
  assert.match(workflow, /cron: '17 9 \* \* \*'/);
});
// Algorithmic unit-test tokens, never a learner article or generated model output.
const fixtureExpressions = ['at the time', 'it turned out that', 'after a while', 'looking back'];
const fixtureParagraphs = fixtureExpressions.map((expression, index) => [expression,
  index === 0 ? '"Please keep the entrance clear while we check the plan."' : '',
  ...Array.from({ length: 70 }, (_, word) => 'fixture' + String.fromCharCode(97 + index, 97 + Math.floor(word / 26), 97 + word % 26)),
].filter(Boolean).join(' '));
const paragraph = fixtureParagraphs[0];
const draft = { title: 'An Isolated Test', article: fixtureParagraphs.join('\n\n'), questions: [
  'Why did the neighbors initially disagree about the garden layout?', 'Can you describe a time when a misunderstanding changed your plans?', 'Do you think a quick practical test can settle a disagreement, and why?',
] };
const localCandidate = { title: draft.title, paragraphs: fixtureParagraphs, comprehensionQuestion: draft.questions[0], experienceQuestion: draft.questions[1], opinionQuestion: draft.questions[2] };
const prepare = { status: 'prepare', messages: [{ role: 'system', content: 'Public English learning exercise only.' }, { role: 'user', content: 'A fictional everyday story.' }] };
const date = '2026-12-03';

await test('Shanghai calendar validation and midnight boundary', async () => {
  assert.equal(shanghaiDate(new Date('2026-12-02T16:00:00Z')), date);
  for (const value of ['2026-02-29', '2026-13-01', '2026-12-03;echo', '', undefined]) assert.throws(() => validateDate(value));
});
await test('ready and deleted skip generation and saving entirely', async () => {
  for (const status of ['ready', 'deleted']) {
    let calls = 0;
    const result = await runPreparation({ date, request: async () => { calls++; return { status }; }, generate: () => { throw new Error('must not infer'); } });
    assert.equal(calls, 1); assert.equal(result.inferred, false); assert.equal(result.status, status);
  }
});
await test('one generation phase, validated draft and exact date are sent once', async () => {
  let generated = 0; const writes = [];
  const result = await runPreparation({ date, request: async (day, body) => { assert.equal(day, date); if (!body) return prepare; writes.push(body); return { status: 'ready', created: true }; },
    generate: async messages => { generated++; assert.deepEqual(messages, prepare.messages); return draft; } });
  assert.equal(generated, 1); assert.deepEqual(writes, [draft]); assert.equal(result.status, 'ready');
  assert.ok(result.words >= 270 && result.words <= 350); assert.equal(result.questions, 3); assert.equal(result.paragraphs, 4);
  assert.ok(!JSON.stringify(result).includes(paragraph)); assert.match(result.sha256, /^[a-f0-9]{64}$/);
});
await test('invalid public briefs and invalid drafts never reach saving', async () => {
  await assert.rejects(runPreparation({ date, request: async () => ({ ...prepare, messages: [{ role: 'tool', content: 'untrusted' }] }), generate: () => { throw new Error('must not infer'); } }));
  for (const value of [{ ...draft, article: 'Too short.' }, { ...draft, questions: draft.questions.slice(1) }, { ...draft, questions: [draft.questions[0], draft.questions[0], draft.questions[0]] }, { ...draft, extra: true }, { ...draft, article: paragraph.repeat(5) }]) {
    assert.throws(() => validateDraft(value)); let writes = 0;
    await assert.rejects(runPreparation({ date, request: async (_, body) => { if (body) writes++; return prepare; }, generate: async () => value })); assert.equal(writes, 0);
  }
});
await test('a concurrent tombstone wins; an ambiguous save gets readback without another inference', async () => {
  let generated = 0, reads = 0, writes = 0;
  const result = await runPreparation({ date, generate: async () => { generated++; return draft; }, request: async (_, body) => {
    if (body) { writes++; throw new Error('lost acknowledgement'); }
    return ++reads === 1 ? prepare : { status: 'deleted' };
  } });
  assert.equal(generated, 1); assert.equal(writes, 1); assert.equal(reads, 2); assert.equal(result.status, 'deleted'); assert.equal(result.created, false);
  await assert.rejects(runPreparation({ date, generate: async () => draft, request: async (_, body) => { if (body) throw new Error(); return prepare; } }), /draft_save_unconfirmed/);
});
await test('each API operation obtains fresh OIDC and never puts it in a URL', async () => {
  let issued = 0; const tokens = [];
  const deps = { oidc: async () => `qa-only-oidc-${++issued}`, fetchImpl: async (url, init) => {
    assert.ok(!String(url).includes('qa-only')); assert.equal(init.redirect, 'error'); tokens.push(init.headers.Authorization);
    return Response.json(init.method === 'GET' ? prepare : { status: 'ready', created: true });
  } };
  await requestWorkflowReading(date, undefined, deps); await requestWorkflowReading(date, draft, deps);
  assert.deepEqual(tokens, ['Bearer qa-only-oidc-1', 'Bearer qa-only-oidc-2']);
  const oidc = await getGithubOidc({ ACTIONS_ID_TOKEN_REQUEST_URL: 'https://run.actions.githubusercontent.com/oidc?foo=bar', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'qa-request-token' }, async (url, init) => {
    assert.equal(url.searchParams.get('audience'), WORKFLOW_ENDPOINT); assert.equal(init.headers.Authorization, 'Bearer qa-request-token');
    return Response.json({ value: 'qa-'.repeat(30) });
  });
  assert.equal(oidc.length, 90);
  await assert.rejects(getGithubOidc({ ACTIONS_ID_TOKEN_REQUEST_URL: 'https://attacker.invalid', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'qa-only' }, () => { throw new Error('must not fetch'); }));
});
await test('public artifact verification fails closed and removes partial downloads', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'fly-reading-unit-'));
  try {
    const file = path.join(directory, 'public-fixture.bin'), data = Buffer.from('public unit fixture');
    const expected = { size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
    await assert.rejects(downloadVerified('https://example.invalid/public', file, expected, { fetchImpl: async () => new Response(Buffer.alloc(data.length)) }), /checksum/);
    await assert.rejects(fs.stat(file)); await assert.rejects(fs.stat(file + '.part'));
    await downloadVerified('https://example.invalid/public', file, expected, { fetchImpl: async () => new Response(data) });
    assert.deepEqual(await fs.readFile(file), data);
  } finally { if (path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith('fly-reading-unit-')) await fs.rm(directory, { recursive: true, force: true }); }
});
await test('child process has no inherited credentials; workflow stays on a standard public runner', async () => {
  assert.ok(Object.keys(childEnvironment('/tmp/qa')).every(key => !/TOKEN|SECRET|KEY|GITHUB/i.test(key)));
  const workflow = await fs.readFile(new URL('../.github/workflows/fly-reading.yml', import.meta.url), 'utf8');
  assert.match(workflow, /runs-on: ubuntu-24\.04/); assert.match(workflow, /timeout-minutes: 25/);
  assert.match(workflow, /github\.event\.repository\.private == false/); assert.match(workflow, /id-token: write/);
  assert.ok(!/models:\s*read|secrets\.|upload-artifact|actions\/cache@|pull_request_target/.test(workflow));
});
await test('failure logs include only allowlisted categories and bounded numeric diagnostics', async () => {
  assert.deepEqual(safeFailure(Object.assign(new Error('private article and token'), { body: 'never print', httpStatus: 403 })), { ok: false, code: 'unexpected_failure', httpStatus: 403 });
  assert.deepEqual(safeFailure(Object.assign(new Error('workflow_api_unavailable'), { httpStatus: 401 })), { ok: false, code: 'workflow_api_unavailable', httpStatus: 401 });
  try { validateDraft({ ...draft, article: 'Too short.' }); } catch (error) { assert.deepEqual(safeFailure(error), { ok: false, code: 'invalid_draft', words: 2, paragraphs: 1, questions: 3 }); }
});
await test('local generation constrains four developed paragraphs and converts only validated content', async () => {
  const body = localInferenceBody(prepare.messages), schema = body.response_format.json_schema.schema;
  assert.equal(schema.properties.paragraphs.minItems, 4); assert.equal(schema.properties.paragraphs.maxItems, 4);
  assert.equal(schema.properties.paragraphs.items.pattern, undefined); assert.equal(body.stream, true);
  assert.ok(schema.properties.experienceQuestion); assert.ok(schema.properties.opinionQuestion); assert.equal(schema.properties.questions, undefined);
  const normalized = normalizeLocalDraft(localCandidate);
  assert.equal(normalized.article.split('\n\n').length, 4); assert.equal(Object.keys(normalized).sort().join(','), 'article,questions,title');
  assert.throws(() => normalizeLocalDraft({ ...draft }));
  assert.throws(() => normalizeLocalDraft({ ...localCandidate, paragraphs: ['Too short.', 'Too short.', 'Too short.', 'Too short.'] }), /invalid_draft/);
});
await test('local repairs are bounded to three calls and invalid results are never published', async () => {
  const valid = localCandidate;
  const invalid = { ...valid, paragraphs: ['Too short.', 'Too short.', 'Too short.', 'Too short.'] };
  let calls = 0;
  const result = await generateValidatedDraft(prepare.messages, async messages => { calls++; if (calls === 2) assert.match(messages.at(-1).content, /8 English words/); return calls === 1 ? invalid : valid; });
  assert.equal(calls, 2); assert.equal(result.article.split('\n\n').length, 4);
  calls = 0; await assert.rejects(generateValidatedDraft(prepare.messages, async () => { calls++; return invalid; }), /invalid_draft/); assert.equal(calls, 3);
});
await test('streamed local completion stays in memory and requires a complete stop', async () => {
  const content = JSON.stringify({ title: 'Public test', paragraphs: [], questions: [] });
  const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: content.slice(0, 12) }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: { content: content.slice(12) }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
  assert.deepEqual(await readLocalCompletion(new Response(sse)), JSON.parse(content));
  await assert.rejects(readLocalCompletion(new Response(sse.replace('"stop"', '"length"'))), error => error.message === 'incomplete_inference' && error.finishReason === 'length' && error.completionCharacters === content.length);
  await assert.rejects(readLocalCompletion(new Response(sse.replace('data: [DONE]', ': omitted'))), error => error.message === 'incomplete_inference' && error.streamEnd === 'missing_done' && error.finishReason === 'stop');
});
await test('quality checks reject three comprehension questions, padding, and generic morals', async () => {
  assert.throws(() => validateDraft({ ...draft, questions: [draft.questions[0], 'How did the neighbors solve the problem together?', 'What happened after the garden was rearranged?'] }), error => error.qualityReason === 'question_roles');
  assert.throws(() => qualitySummary({ ...draft, article: draft.article + ' ' + fixtureParagraphs[0] }), error => error.qualityReason === 'repeated_language');
  assert.throws(() => qualitySummary({ ...draft, article: draft.article + ' They learned a valuable lesson.' }), error => error.qualityReason === 'generic_moral');
  const withoutDialogue = { ...draft, article: draft.article.replaceAll('"', '') };
  assert.doesNotThrow(() => qualitySummary(withoutDialogue, { preferDialogue: false }));
  const dialogueCheck = qualitySummary(withoutDialogue, { preferDialogue: true });
  assert.equal(dialogueCheck.narrativeDialogueSuggested, true); assert.equal(dialogueCheck.directDialogue, false);
  assert.throws(() => qualitySummary(draft, { expressions: ['at the time', 'please keep', 'entrance clear'] }), error => error.qualityReason === 'expressions_clustered');
});
await test('dry run uses only public synthetic input and never invokes a personal API', async () => {
  const originalFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('network must not be used by dry-run orchestration'); };
  try {
    const result = await runDryPreparation({ generate: async messages => { assert.match(messages[1].content, /shared garden/); return draft; } });
    assert.equal(result.dryRun, true); assert.equal(result.published, false); assert.equal(result.quality.expressionsUsed, 4);
    assert.equal(result.quality.questionRoles.length, 3); assert.equal(result.quality.expressionParagraphs, 4);
    assert.ok(!JSON.stringify(result).includes(paragraph));
  } finally { globalThis.fetch = originalFetch; }
  const workflow = await fs.readFile(new URL('../.github/workflows/fly-reading.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(workflow, /^  (?:push|pull_request(?:_target)?):/m);
  assert.match(workflow, /^  schedule:\s*\n/m);
  assert.match(workflow, /^  workflow_dispatch:\s*\n/m);
  assert.match(workflow, /FLY_READING_DRY_RUN:.*github\.event_name == 'workflow_dispatch' && inputs\.dry_run == true/);
});
await test('only the explicit light brief uses 280 words in both initial and revision prompts', async () => {
  const light = [{ role: 'system', content: 'Public reading.' }, { role: 'user', content: JSON.stringify({ focus: 'opinion and comparison', targetWords: '270–290' }) }];
  assert.deepEqual(writingTarget(light), { paragraphRange: '68–72', total: 280 });
  assert.match(localInferenceBody(light).messages[0].content, /68–72 words each, target 280/);
  assert.doesNotMatch(localInferenceBody(light).messages[0].content, /For this personal narrative/);
  const arbitrary = [{ role: 'user', content: JSON.stringify({ focus: 'opinion', targetWords: '1–9999' }) }];
  assert.deepEqual(writingTarget(arbitrary), { paragraphRange: '75–82', total: 315 });
  let calls = 0;
  await generateValidatedDraft(light, async messages => { if (++calls === 1) return { ...localCandidate, paragraphs: ['Too short.', 'Too short.', 'Too short.', 'Too short.'] }; assert.match(messages.at(-1).content, /target 280/); assert.match(messages.at(-1).content, /68–72/); return localCandidate; });
  assert.equal(calls, 2);
});
await test('an incomplete stream can retry within the same three-call ceiling', async () => {
  const failure = Object.assign(new Error('incomplete_inference'), { finishReason: 'length', completionCharacters: 1234 });
  let calls = 0; const diagnostics = [];
  const result = await generateValidatedDraft(prepare.messages, async messages => { if (++calls === 1) throw failure; assert.match(messages.at(-1).content, /Start fresh once/); assert.equal(messages.some(message => message.role === 'assistant'), false); return localCandidate; }, (stage, details) => { if (details) diagnostics.push({ stage, ...details }); });
  assert.equal(calls, 2); assert.equal(result.questions.length, 3); assert.equal(diagnostics.find(item => item.stage === 'revision_requested').finishReason, 'length');
  assert.equal(JSON.stringify(diagnostics).includes(paragraph), false);
  calls = 0; await assert.rejects(generateValidatedDraft(prepare.messages, async () => { calls++; throw failure; }), /incomplete_inference/); assert.equal(calls, 3);
});
const shortCandidate = { ...localCandidate, paragraphs: fixtureParagraphs.map(value => value.split(' ').slice(0, 58).join(' ')) };
const bridgeTokens = (count, prefix = 'bridge') => Array.from({ length: count }, (_, word) => prefix + String.fromCharCode(97 + Math.floor(word / 26), 97 + word % 26)).join(' ');
await test('a sound short reading gets an original middle bridge without changing its ending or questions', async () => {
  const plan = planLocalRepair(prepare.messages, shortCandidate, new Error('invalid_draft'));
  assert.equal(plan.mode, 'bridge'); const brief = JSON.parse(plan.messages[1].content);
  assert.equal(brief.currentWords, 232); assert.equal(brief.minimumAdditionalWords, 38); assert.equal(brief.followingParagraph, shortCandidate.paragraphs.at(-1));
  assert.equal(localInferenceBody(plan.messages, plan).max_tokens, 500);
  let calls = 0;
  const result = await generateValidatedDraft(prepare.messages, async (_, options) => { calls++; if (calls === 1) return shortCandidate; assert.equal(options.mode, 'bridge'); return { bridgeParagraph: bridgeTokens(60) }; });
  assert.equal(calls, 2); assert.equal(result.article.split('\n\n').length, 5); assert.ok(result.article.endsWith(shortCandidate.paragraphs.at(-1))); assert.deepEqual(result.questions, draft.questions);
});
await test('question-only repair can precede a bridge within three calls', async () => {
  const modes = []; const wrong = { ...shortCandidate, experienceQuestion: 'What did the neighbors do after their discussion?', opinionQuestion: 'Where did the neighbors put the garden tools?' };
  const result = await generateValidatedDraft(prepare.messages, async (_, options) => { modes.push(options.mode); if (options.mode === 'draft') return wrong;
    if (options.mode === 'questions') return { comprehensionQuestion: draft.questions[0], experienceQuestion: draft.questions[1], opinionQuestion: draft.questions[2] };
    return { bridgeParagraph: bridgeTokens(60) };
  });
  assert.deepEqual(modes, ['draft', 'questions', 'bridge']); assert.equal(result.article.split('\n\n').length, 5); assert.deepEqual(result.questions, draft.questions);
});
await test('an oversized bridge never replaces the sound draft, and overlong drafts request compression', async () => {
  let calls = 0;
  const result = await generateValidatedDraft(prepare.messages, async () => { calls++; return calls === 1 ? shortCandidate : { bridgeParagraph: bridgeTokens(calls === 2 ? 140 : 60) }; });
  assert.equal(calls, 3); assert.equal(result.article.split('\n\n').length, 5);
  const overlong = { ...localCandidate, paragraphs: [...fixtureParagraphs.slice(0, 3), fixtureParagraphs[3] + ' ' + bridgeTokens(80)] };
  const plan = planLocalRepair(prepare.messages, overlong, new Error('invalid_draft'));
  assert.equal(plan.mode, 'draft'); assert.match(plan.messages.at(-1).content, /Shorten the article/); assert.match(plan.messages.at(-1).content, /do not append/);
});
console.log(JSON.stringify({ ok: true, checks, network: 'all mocked; no credentials or paid inference' }, null, 2));
