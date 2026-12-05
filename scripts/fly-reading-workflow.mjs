import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { prepareRuntime, childEnvironment } from './fly-reading-runtime.mjs';

export const WORKFLOW_ENDPOINT = 'https://fly-view-personal.vercel.app/api/workflow-reading';
export const shanghaiDate = (date = new Date()) => new Date(date.getTime() + 8 * 60 * 60_000).toISOString().slice(0, 10);
export function scheduledReadingDate(now, evening) {
  const today = shanghaiDate(now);
  // A delayed evening invocation may actually be running after local midnight.
  // In that case finish the newly current lesson, which still has an upcoming morning slot.
  return evening && now.getTime() >= Date.parse(today + 'T16:30:00+08:00')
    ? new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10) : today;
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const wordCount = value => (value.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []).length;
const SAFE_ERRORS = new Set(['invalid_date', 'invalid_draft', 'invalid_brief_status', 'invalid_public_brief', 'empty_response', 'response_too_large', 'invalid_response_json', 'github_oidc_unavailable', 'github_oidc_rejected', 'invalid_github_oidc', 'workflow_api_unavailable', 'local_model_start_failed', 'local_model_start_timeout', 'local_inference_failed', 'incomplete_inference', 'invalid_model_json', 'draft_save_unconfirmed', 'invalid_save_confirmation', 'untrusted_workflow_context', 'unsupported_runtime', 'runtime_extract_failed', 'runtime_binary_missing', 'public_artifact_range_failed', 'public_artifact_size_mismatch', 'public_artifact_download_failed', 'public_artifact_checksum_mismatch']);
const QUALITY_REASONS = new Set(['question_roles', 'repeated_language', 'generic_moral', 'expressions_clustered']);
export function safeFailure(error) {
  const result = { ok: false, code: SAFE_ERRORS.has(error?.message) ? error.message : ['AbortError', 'TimeoutError'].includes(error?.name) ? 'deadline_exceeded' : 'unexpected_failure' };
  for (const key of ['httpStatus', 'words', 'paragraphs', 'questions', 'completionCharacters']) if (Number.isSafeInteger(error?.[key]) && error[key] >= 0 && error[key] <= 1_000_000) result[key] = error[key];
  if (['UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT'].includes(error?.cause?.code)) result.networkCode = error.cause.code;
  if (QUALITY_REASONS.has(error?.qualityReason)) result.qualityReason = error.qualityReason;
  if (['length', 'stop', 'content_filter', 'other'].includes(error?.finishReason)) result.finishReason = error.finishReason;
  if (['missing_done', 'missing_stop', 'empty_content', 'invalid_choices', 'transport_error'].includes(error?.streamEnd)) result.streamEnd = error.streamEnd;
  return result;
}
export function validateDate(value) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) throw new Error('invalid_date');
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error('invalid_date');
  return value;
}
function normalizedDraftStructure(value) {
  const english = text => typeof text === 'string' && /[A-Za-z]/.test(text) && !/[\u3400-\u9fff]/.test(text);
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== 'article,questions,title'
    || !english(value.title) || value.title.length > 160 || !value.title.trim()
    || !english(value.article) || value.article.length > 6000
    || value.article.trim().split(/\n\s*\n/).length < 3 || value.article.trim().split(/\n\s*\n/).length > 6
    || /(?:^|\n)\s*(?:#{1,6}\s|IELTS Speaking Practice|Questions?:)/i.test(value.article)
    || !Array.isArray(value.questions) || value.questions.length !== 3
    || value.questions.some(question => !english(question) || question.length > 400 || wordCount(question) < 5 || !question.trim().endsWith('?'))
    || new Set(value.questions.map(question => question.trim().toLowerCase())).size !== 3) throw Object.assign(new Error('invalid_draft'), {
      words: typeof value?.article === 'string' ? wordCount(value.article) : 0,
      paragraphs: typeof value?.article === 'string' ? value.article.trim().split(/\n\s*\n/).length : 0,
      questions: Array.isArray(value?.questions) ? value.questions.length : 0,
    });
  const result = { title: value.title.trim(), article: value.article.trim(), questions: value.questions.map(question => question.trim()) };
  qualitySummary(result); return result;
}
function invalidLength(draft) {
  return Object.assign(new Error('invalid_draft'), { words: wordCount(draft.article), paragraphs: draft.article.split(/\n\s*\n/).length, questions: draft.questions.length });
}
export function validateDraft(value) {
  const result = normalizedDraftStructure(value), words = wordCount(result.article);
  if (words < 270 || words > 350) throw invalidLength(result);
  return result;
}
export function qualitySummary(draft, { preferDialogue = false, expressions = [] } = {}) {
  const fail = qualityReason => { throw Object.assign(new Error('invalid_draft'), { qualityReason, words: wordCount(draft.article), paragraphs: draft.article.split(/\n\s*\n/).length, questions: draft.questions.length }); };
  const [comprehension, experience, opinion] = draft.questions;
  if (!/^(?:what|why|how|where|when|who|which)\b/i.test(comprehension) || /\b(?:you|your)\b/i.test(comprehension)
    || !/\b(?:you|your)\b/i.test(experience) || !/\b(?:ever|time|experience|happened|remember|recall|when)\b/i.test(experience)
    || !/\b(?:you|your)\b/i.test(opinion) || !/\b(?:think|agree|opinion|should|would|better|important|prefer)\b/i.test(opinion) || !/\b(?:why|reasons?)\b/i.test(opinion)) fail('question_roles');
  const words = draft.article.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g) ?? [], seen = new Set();
  for (let i = 0; i + 10 <= words.length; i++) { const phrase = words.slice(i, i + 10).join(' '); if (seen.has(phrase)) fail('repeated_language'); seen.add(phrase); }
  if (/\b(?:learned a valuable lesson|decided to be more intentional|be more aware of my surroundings and my responsibilities)\b/i.test(draft.article)) fail('generic_moral');
  const dialogue = /["“][^"”\n]{10,240}["”]/.test(draft.article);
  const paragraphs = draft.article.toLowerCase().split(/\n\s*\n/);
  const hits = paragraphs.map(paragraph => expressions.filter(expression => paragraph.includes(expression.toLowerCase())).length);
  if (hits[0] > 2) fail('expressions_clustered');
  return { questionRoles: ['comprehension', 'personal_experience', 'opinion_with_reasons'], repeatedTenWordPhrases: 0,
    narrativeDialogueSuggested: preferDialogue, directDialogue: dialogue,
    expressionsUsed: expressions.filter(expression => draft.article.toLowerCase().includes(expression.toLowerCase())).length,
    expressionParagraphs: hits.filter(count => count > 0).length };
}
function qualityOptions(messages) {
  for (const message of messages) {
    if (message.role !== 'user') continue;
    try { const brief = JSON.parse(message.content); if (typeof brief.focus !== 'string') continue;
      return { preferDialogue: /personal narrative|clear sequence/i.test(brief.focus), lighter: brief.targetWords === '270–290', expressions: Array.isArray(brief.expressions) ? brief.expressions.filter(value => typeof value === 'string' && value.length < 80).slice(0, 8) : [] };
    } catch { }
  }
  return {};
}
export function writingTarget(messages) {
  // Only the explicit server-defined light tier changes the target; arbitrary ranges do not.
  return qualityOptions(messages).lighter ? { paragraphRange: '68–72', total: 280 } : { paragraphRange: '75–82', total: 315 };
}
function messagesFromResponse(value) {
  if (!value || !['ready', 'deleted', 'prepare'].includes(value.status)) throw new Error('invalid_brief_status');
  if (value.status !== 'prepare') return null;
  if (!Array.isArray(value.messages) || value.messages.length < 1 || value.messages.length > 4
    || value.messages.some(item => !item || !['system', 'user'].includes(item.role) || typeof item.content !== 'string' || item.content.length > 12000)
    || JSON.stringify(value.messages).length > 24000) throw new Error('invalid_public_brief');
  return value.messages.map(({ role, content }) => ({ role, content }));
}
export async function boundedJson(response, maxBytes = 64 * 1024) {
  if (!response.body) throw new Error('empty_response');
  let size = 0; const chunks = [];
  for await (const chunk of response.body) { size += chunk.length; if (size > maxBytes) throw new Error('response_too_large'); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Error('invalid_response_json'); }
}
export async function getGithubOidc(env = process.env, fetchImpl = fetch) {
  let url; try { url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL); } catch { throw new Error('github_oidc_unavailable'); }
  if (url.protocol !== 'https:' || !(url.hostname === 'token.actions.githubusercontent.com' || url.hostname.endsWith('.actions.githubusercontent.com'))
    || url.username || url.password || url.port || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) throw new Error('github_oidc_unavailable');
  url.searchParams.set('audience', WORKFLOW_ENDPOINT);
  const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw Object.assign(new Error('github_oidc_rejected'), { httpStatus: response.status });
  const data = await boundedJson(response, 32 * 1024);
  if (typeof data.value !== 'string' || data.value.length < 50 || data.value.length > 20000 || /\s/.test(data.value)) throw new Error('invalid_github_oidc');
  return data.value;
}
export async function requestWorkflowReading(date, draft, { fetchImpl = fetch, oidc = getGithubOidc, reserve = false } = {}) {
  // A new short-lived token is fetched for each call, including the POST after long CPU inference.
  const token = await oidc();
  const url = new URL(WORKFLOW_ENDPOINT);
  if (!draft) url.searchParams.set('date', date);
  if (reserve) url.searchParams.set('purpose','reserve');
  const response = await fetchImpl(url.toString(), {
    method: draft ? 'POST' : 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(draft ? { 'Content-Type': 'application/json' } : {}) },
    ...(draft ? { body: JSON.stringify({ date, draft }) } : {}),
  });
  if (!response.ok) throw Object.assign(new Error('workflow_api_unavailable'), { httpStatus: response.status });
  return boundedJson(response);
}
async function freePort() {
  const server = net.createServer(); await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}
export function localInferenceBody(messages, { mode = 'draft' } = {}) {
  if (mode !== 'draft') {
    const properties = mode === 'bridge' ? { bridgeParagraph: { type: 'string' } } : {
      comprehensionQuestion: { type: 'string' }, experienceQuestion: { type: 'string' }, opinionQuestion: { type: 'string' },
    };
    return { messages, stream: true, max_tokens: mode === 'bridge' ? 500 : 400, temperature: 0.6, top_p: 0.8, top_k: 20, min_p: 0,
      presence_penalty: 0.5, reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false },
      response_format: { type: 'json_schema', json_schema: { name: 'local_reading_patch', strict: true, schema: {
        type: 'object', additionalProperties: false, required: Object.keys(properties), properties,
      } } },
    };
  }
  const narrative = qualityOptions(messages).preferDialogue;
  const target = writingTarget(messages);
  const transport = `\nLocal output format overrides the transport fields above: return title, paragraphs, comprehensionQuestion, experienceQuestion, opinionQuestion. Use EXACTLY FOUR paragraphs of roughly ${target.paragraphRange} words each, target ${target.total} words total. Write natural B2–C1 English with varied sentence structures, concrete details and clear cause and effect. Avoid repeating sentences or long phrases, padding, vague moral lessons, and phrases such as "learned a valuable lesson". Weave the supplied expressions across the passage; never crowd three or four into the opening. ` +
    (narrative ? 'For this personal narrative, develop a specific incident with a believable misunderstanding or change and a concrete resolution. A short line of natural dialogue can help when it fits the scene, but dialogue is optional. Show feelings through actions rather than generic statements. ' : 'Follow the requested focus and genre: use specific everyday examples and reasoned comparisons when appropriate. Do not force an opinion or comparison passage into a fictional dialogue. ') +
    'comprehensionQuestion asks what happened or why, answerable from the passage, without addressing the reader as you. experienceQuestion asks the reader to recall their own past experience, e.g. "Can you recall a time when ...?". opinionQuestion asks what the reader thinks and why, e.g. "Do you think ... , and why?". Make all three questions specific to the passage and end each with a question mark. They must be three different tasks, not three comprehension questions. The program joins paragraphs into article and collects the questions afterwards.';
  return { messages: messages.map(message => message.role === 'system' ? { ...message, content: message.content + transport } : message),
    stream: true, max_tokens: 2000, temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0,
    presence_penalty: 1.5, reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false },
    response_format: { type: 'json_schema', json_schema: { name: 'daily_reading', strict: true, schema: {
      type: 'object', additionalProperties: false, required: ['title', 'paragraphs', 'comprehensionQuestion', 'experienceQuestion', 'opinionQuestion'], properties: {
        title: { type: 'string' },
        paragraphs: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'string' } },
        comprehensionQuestion: { type: 'string' }, experienceQuestion: { type: 'string' }, opinionQuestion: { type: 'string' },
      },
    } } },
  };
}
function candidateDraft(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'comprehensionQuestion,experienceQuestion,opinionQuestion,paragraphs,title'
    || typeof value.title !== 'string' || ![value.comprehensionQuestion, value.experienceQuestion, value.opinionQuestion].every(question => typeof question === 'string')
    || !Array.isArray(value.paragraphs) || value.paragraphs.length < 4 || value.paragraphs.length > 6
    || value.paragraphs.some(paragraph => typeof paragraph !== 'string' || /[\r\n]/.test(paragraph))) throw new Error('invalid_model_json');
  return { title: value.title, article: value.paragraphs.join('\n\n'), questions: [value.comprehensionQuestion, value.experienceQuestion, value.opinionQuestion] };
}
export function normalizeLocalDraft(value) {
  return validateDraft(candidateDraft(value));
}
export async function readLocalCompletion(response) {
  if (!response.body) throw new Error('empty_response');
  const decoder = new TextDecoder(); let pending = '', content = '', size = 0, finished = false, done = false;
  const incomplete = details => Object.assign(new Error('incomplete_inference'), { completionCharacters: content.length, ...details });
  try { for await (const chunk of response.body) {
    // SSE repeats metadata for every token; keep a separate bound on the actual text below.
    size += chunk.length; if (size > 1024 * 1024) throw new Error('response_too_large');
    pending += decoder.decode(chunk, { stream: true });
    for (;;) {
      const newline = pending.indexOf('\n'); if (newline < 0) break;
      const line = pending.slice(0, newline).trim(); pending = pending.slice(newline + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim(); if (data === '[DONE]') { done = true; break; }
      let item; try { item = JSON.parse(data); } catch { throw new Error('invalid_response_json'); }
      if (!Array.isArray(item.choices) || item.choices.length !== 1) throw incomplete({ streamEnd: 'invalid_choices' });
      const choice = item.choices[0];
      if (typeof choice.delta?.content === 'string') content += choice.delta.content;
      if (content.length > 12000) throw new Error('response_too_large');
      if (choice.finish_reason) { if (choice.finish_reason !== 'stop') throw incomplete({ finishReason: ['length', 'content_filter'].includes(choice.finish_reason) ? choice.finish_reason : 'other' }); finished = true; }
    }
    if (done) break;
  } } catch (error) {
    if (['incomplete_inference', 'response_too_large', 'invalid_response_json'].includes(error.message)) throw error;
    throw Object.assign(incomplete({ streamEnd: 'transport_error', ...(finished ? { finishReason: 'stop' } : {}) }), { cause: error.cause });
  }
  if (!done || !finished || !content) throw incomplete({ streamEnd: !done ? 'missing_done' : !finished ? 'missing_stop' : 'empty_content', ...(finished ? { finishReason: 'stop' } : {}) });
  try { return JSON.parse(content); } catch { throw new Error('invalid_model_json'); }
}
export function planLocalRepair(messages, candidate, error) {
  const target = writingTarget(messages); let draft;
  try { draft = candidateDraft(candidate); } catch { }
  if (!draft) return { mode: 'draft', messages: [...messages, { role: 'user', content: `The previous local output did not finish as valid JSON. Start fresh once. Return only the requested five JSON fields, with no reasoning or commentary. Complete four concise paragraphs, target ${target.total} words total (${target.paragraphRange} per paragraph), and the three distinct question roles. End the JSON cleanly; do not continue after the questions.` }] };
  let issue;
  try { normalizedDraftStructure(draft); qualitySummary(draft, qualityOptions(messages)); } catch (failure) { issue = failure; }
  if (issue?.qualityReason === 'question_roles') return { mode: 'questions', messages: [
    { role: 'system', content: 'Edit only three English questions for the supplied public fictional reading. Return JSON with comprehensionQuestion, experienceQuestion, opinionQuestion. The first starts What, Why, How, Where, When, Who or Which and asks about a specific fact in the passage, without you or your. The second asks the reader to recall their own past experience using you and a time, ever, recall or remember. The third asks what the reader thinks and why, using you, think or opinion, and why or reasons. All end with a question mark and concern this particular situation. Do not rewrite the article or add answers.' },
    { role: 'user', content: JSON.stringify({ title: draft.title, article: draft.article }) },
  ] };
  const measured = wordCount(draft.article);
  if (!issue && measured >= 200 && measured < 270 && candidate.paragraphs.length < 6) {
    const desired = Math.min(85, Math.max(45, target.total - measured));
    return { mode: 'bridge', messages: [
      { role: 'system', content: 'Write exactly one original middle paragraph to connect the supplied public reading to its existing ending. Return JSON with bridgeParagraph only. Add a concrete action, relevant observation, exchange or example that fits the situation and advances it. Preserve the people, timeline, genre and outcome. Do not repeat earlier events, paraphrase existing sentences, introduce a new ending, add generic moral lessons, or pad with filler. Use natural varied B2–C1 English and no headings.' },
      { role: 'user', content: JSON.stringify({ title: draft.title, contextBefore: candidate.paragraphs.slice(0, -1), followingParagraph: candidate.paragraphs.at(-1),
        currentWords: measured, minimumAdditionalWords: 270 - measured, maximumAdditionalWords: 350 - measured, targetAdditionalWords: desired,
        instruction: `Write about ${desired} words, approximately 45–85. This paragraph will be inserted immediately before followingParagraph. Supply useful new detail, not a rewrite of the surrounding paragraphs.` }) },
    ] };
  }
  const directive = measured > 350
    ? `Shorten the article by about ${measured - target.total} words. Remove redundant details and keep the essential scene or reasoning; do not append anything.`
    : `Repair the specific quality issue ${QUALITY_REASONS.has(issue?.qualityReason ?? error?.qualityReason) ? issue?.qualityReason ?? error.qualityReason : 'length_or_format'}. Replace defective passages, rather than repeating the same draft.`;
  return { mode: 'draft', messages: [...messages, { role: 'assistant', content: JSON.stringify(candidate) }, { role: 'user', content: `${directive} The article actually contains ${measured} English words; it needs 270–350, target ${target.total}. Write four coherent paragraphs around ${target.paragraphRange} words each. Preserve factual comprehension, the reader's own past experience, and opinion with reasons as three different questions. Return title, paragraphs, comprehensionQuestion, experienceQuestion, opinionQuestion.` }] };
}
function applyLocalPatch(candidate, patch, mode) {
  if (mode === 'draft') return patch;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('invalid_model_json');
  if (mode === 'questions') {
    if (Object.keys(patch).sort().join(',') !== 'comprehensionQuestion,experienceQuestion,opinionQuestion' || !Object.values(patch).every(value => typeof value === 'string')) throw new Error('invalid_model_json');
    return { ...candidate, ...patch };
  }
  if (Object.keys(patch).join(',') !== 'bridgeParagraph' || typeof patch.bridgeParagraph !== 'string' || /[\r\n]/.test(patch.bridgeParagraph) || !patch.bridgeParagraph.trim() || patch.bridgeParagraph.length > 1500) throw new Error('invalid_model_json');
  const combined = { ...candidate, paragraphs: [...candidate.paragraphs.slice(0, -1), patch.bridgeParagraph.trim(), candidate.paragraphs.at(-1)] };
  const draft = candidateDraft(combined);
  if (wordCount(draft.article) > 350) throw invalidLength(draft);
  return combined;
}
export async function generateValidatedDraft(messages, infer, progress = () => {}) {
  let current = messages, mode = 'draft', candidate;
  // One draft and at most two focused local repairs, sharing the same 14-minute CPU deadline.
  for (let attempt = 0; attempt < 3; attempt++) {
    progress(attempt === 0 ? 'inference' : 'inference_revision', { localCall: attempt + 1, repairMode: mode });
    try {
      const output = await infer(current, { mode }); candidate = applyLocalPatch(candidate, output, mode);
      const normalized = normalizeLocalDraft(candidate); qualitySummary(normalized, qualityOptions(messages));
      progress('local_draft_validated', { localCalls: attempt + 1, words: wordCount(normalized.article), questions: normalized.questions.length });
      return normalized;
    } catch (error) {
      if (attempt === 2 || !['invalid_draft', 'invalid_model_json', 'incomplete_inference', 'invalid_response_json', 'response_too_large'].includes(error.message)) throw error;
      const repair = planLocalRepair(messages, candidate, error); mode = repair.mode; current = repair.messages;
      progress('revision_requested', { ...safeFailure(error), repairMode: mode, nextLocalCall: attempt + 2 });
    }
  }
  throw new Error('invalid_draft');
}
export async function generateLocalDraft(messages, { directory, runtime, timeoutMs = 14 * 60_000, threads = 4, progress = () => {} } = {}) {
  const prepared = runtime ?? await prepareRuntime(directory, { progress });
  progress('model_loading');
  const port = await freePort(), base = `http://127.0.0.1:${port}`, controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), timeoutMs);
  const executableDirectory = path.dirname(prepared.server);
  const child = spawn(prepared.server, ['--model', prepared.model, '--host', '127.0.0.1', '--port', String(port),
    '--threads', String(threads), '--threads-batch', String(threads), '--ctx-size', '4096', '--parallel', '1',
    '--n-gpu-layers', '0', '--jinja', '--reasoning', 'off', '--chat-template-kwargs', '{"enable_thinking":false}',
    '--no-webui', '--log-disable'], { windowsHide: true, stdio: 'ignore', env: childEnvironment(executableDirectory) });
  let exited = false; child.once('exit', () => { exited = true; }); child.once('error', () => { exited = true; });
  try {
    let healthy = false;
    for (let attempt = 0; attempt < 240; attempt++) {
      if (controller.signal.aborted || exited) throw new Error('local_model_start_failed');
      try { healthy = (await fetch(`${base}/health`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1000)]), redirect: 'error' })).ok; } catch { }
      if (healthy) break; await sleep(500);
    }
    if (!healthy) throw new Error('local_model_start_timeout');
    return await generateValidatedDraft(messages, async (inferenceMessages, repairOptions) => {
      const response = await fetch(`${base}/v1/chat/completions`, { method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(localInferenceBody(inferenceMessages, repairOptions)),
      });
      if (!response.ok) throw Object.assign(new Error('local_inference_failed'), { httpStatus: response.status });
      return readLocalCompletion(response);
    }, progress);
  } finally { clearTimeout(deadline); controller.abort(); child.kill(); }
}
export async function runPreparation({ date = shanghaiDate(), request = requestWorkflowReading, generate = generateLocalDraft, directory, progress = () => {} } = {}) {
  validateDate(date);
  progress('checking_reading');
  const initial = await request(date); const messages = messagesFromResponse(initial);
  if (!messages) return { status: initial.status, created: false, inferred: false };
  const draft = validateDraft(await generate(messages, { directory, progress }));
  const quality = qualitySummary(draft, qualityOptions(messages));
  progress('saving_verified_draft');
  let result;
  try { result = await request(date, draft); }
  catch {
    // An ambiguous save is resolved by readback, never another model call or overwrite.
    const readback = await request(date);
    if (!['ready', 'deleted'].includes(readback.status)) throw new Error('draft_save_unconfirmed');
    result = { status: readback.status, created: false };
  }
  if (!result || !['ready', 'deleted'].includes(result.status) || typeof result.created !== 'boolean') throw new Error('invalid_save_confirmation');
  return { status: result.status, created: result.created, inferred: true,
    words: wordCount(draft.article), paragraphs: draft.article.split(/\n\s*\n/).length, questions: draft.questions.length,
    quality,
    sha256: createHash('sha256').update(JSON.stringify(draft)).digest('hex') };
}
export async function runDryPreparation({ generate = generateLocalDraft, directory, progress = () => {} } = {}) {
  // Entirely public synthetic exercise. Never reads a learner's library, activity, or API.
  const brief = { level: 'B2–C1', style: 'natural American English', topic: 'a misunderstanding while two neighbors organize a shared garden',
    focus: 'personal narrative and clear sequence', targetWords: '300–330', expressions: ['at the time', 'looking back', 'after a while', 'it turned out that'] };
  const messages = [{ role: 'system', content: 'Write an original English reading exercise for an adult B2–C1 learner, never an official IELTS test. Use natural varied American English, a plausible concrete situation, and the four supplied expressions naturally. Use only English. Do not invent facts about a learner or mention real identities. The article needs 270–350 words. Ask exactly three separate questions: factual comprehension, the reader\'s own past experience, and an opinion with reasons. No answers or translations.' }, { role: 'user', content: JSON.stringify(brief) }];
  const draft = validateDraft(await generate(messages, { directory, progress }));
  const quality = qualitySummary(draft, qualityOptions(messages));
  return { dryRun: true, published: false, words: wordCount(draft.article), paragraphs: draft.article.split(/\n\s*\n/).length,
    questions: draft.questions.length, quality, sha256: createHash('sha256').update(JSON.stringify(draft)).digest('hex') };
}
async function main() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REPOSITORY !== 'Felix-Zuo/six-sigma-study-app'
    || !['refs/heads/main', 'refs/heads/feat/fly-view-personal-learning-090'].includes(process.env.GITHUB_REF)
    || !['schedule', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME)) throw new Error('untrusted_workflow_context');
  const date = process.env.FLY_READING_DATE || scheduledReadingDate(new Date(), process.env.FLY_READING_EVENING === 'true'); validateDate(date);
  const dryRun = process.env.FLY_READING_DRY_RUN === 'true';
  if (dryRun && process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch') throw new Error('untrusted_workflow_context');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'fly-reading-'));
  try {
    const options = { date, directory, progress: (stage, diagnostics) => console.log(JSON.stringify({ stage, ...diagnostics })) };
    if (process.env.FLY_READING_RESERVE === 'true') {
      if (dryRun || process.env.GITHUB_EVENT_NAME !== 'schedule' || process.env.FLY_READING_EVENING !== 'true') throw new Error('untrusted_workflow_context');
      options.request = (day, draft) => requestWorkflowReading(day, draft, {reserve:true});
    }
    console.log(JSON.stringify(await (dryRun ? runDryPreparation(options) : runPreparation(options))));
  }
  finally {
    const resolved = path.resolve(directory);
    if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('fly-reading-')) await fs.rm(resolved, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(JSON.stringify(safeFailure(error))); process.exitCode = 1; });
}
