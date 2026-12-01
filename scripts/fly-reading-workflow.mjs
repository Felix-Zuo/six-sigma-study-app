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
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const wordCount = value => (value.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []).length;
const SAFE_ERRORS = new Set(['invalid_date', 'invalid_draft', 'invalid_brief_status', 'invalid_public_brief', 'empty_response', 'response_too_large', 'invalid_response_json', 'github_oidc_unavailable', 'github_oidc_rejected', 'invalid_github_oidc', 'workflow_api_unavailable', 'local_model_start_failed', 'local_model_start_timeout', 'local_inference_failed', 'incomplete_inference', 'invalid_model_json', 'draft_save_unconfirmed', 'invalid_save_confirmation', 'untrusted_workflow_context', 'unsupported_runtime', 'runtime_extract_failed', 'runtime_binary_missing', 'public_artifact_range_failed', 'public_artifact_size_mismatch', 'public_artifact_download_failed', 'public_artifact_checksum_mismatch']);
export function safeFailure(error) {
  const result = { ok: false, code: SAFE_ERRORS.has(error?.message) ? error.message : ['AbortError', 'TimeoutError'].includes(error?.name) ? 'deadline_exceeded' : 'unexpected_failure' };
  for (const key of ['httpStatus', 'words', 'paragraphs', 'questions']) if (Number.isSafeInteger(error?.[key]) && error[key] >= 0 && error[key] <= 1_000_000) result[key] = error[key];
  if (['UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT'].includes(error?.cause?.code)) result.networkCode = error.cause.code;
  return result;
}
export function validateDate(value) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) throw new Error('invalid_date');
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error('invalid_date');
  return value;
}
export function validateDraft(value) {
  const english = text => typeof text === 'string' && /[A-Za-z]/.test(text) && !/[\u3400-\u9fff]/.test(text);
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== 'article,questions,title'
    || !english(value.title) || value.title.length > 160 || !value.title.trim()
    || !english(value.article) || value.article.length > 6000 || wordCount(value.article) < 270 || wordCount(value.article) > 350
    || value.article.trim().split(/\n\s*\n/).length < 3 || value.article.trim().split(/\n\s*\n/).length > 6
    || /(?:^|\n)\s*(?:#{1,6}\s|IELTS Speaking Practice|Questions?:)/i.test(value.article)
    || !Array.isArray(value.questions) || value.questions.length !== 3
    || value.questions.some(question => !english(question) || question.length > 400 || wordCount(question) < 5 || !question.trim().endsWith('?'))
    || new Set(value.questions.map(question => question.trim().toLowerCase())).size !== 3) throw Object.assign(new Error('invalid_draft'), {
      words: typeof value?.article === 'string' ? wordCount(value.article) : 0,
      paragraphs: typeof value?.article === 'string' ? value.article.trim().split(/\n\s*\n/).length : 0,
      questions: Array.isArray(value?.questions) ? value.questions.length : 0,
    });
  return { title: value.title.trim(), article: value.article.trim(), questions: value.questions.map(question => question.trim()) };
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
export async function requestWorkflowReading(date, draft, { fetchImpl = fetch, oidc = getGithubOidc } = {}) {
  // A new short-lived token is fetched for each call, including the POST after long CPU inference.
  const token = await oidc();
  const response = await fetchImpl(`${WORKFLOW_ENDPOINT}${draft ? '' : `?date=${encodeURIComponent(date)}`}`, {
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
export function localInferenceBody(messages) {
  const transport = '\nLocal output format: use title, paragraphs, questions. Replace the article string with an array of EXACTLY FOUR coherent paragraphs. Each paragraph should contain 75–85 English words, about five developed sentences, and end as a complete sentence. Target 320 words total. Develop an opening scene, unfolding incident, reflection, and resolution, with concrete actions and natural details. Do not compress the story into a summary. The program joins paragraphs into the article afterwards. Keep every other content and question requirement above.';
  return { messages: messages.map(message => message.role === 'system' ? { ...message, content: message.content + transport } : message),
    stream: true, max_tokens: 2000, temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0,
    presence_penalty: 1.5, reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false },
    response_format: { type: 'json_schema', json_schema: { name: 'daily_reading', strict: true, schema: {
      type: 'object', additionalProperties: false, required: ['title', 'paragraphs', 'questions'], properties: {
        title: { type: 'string' },
        paragraphs: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'string' } },
        questions: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'string' } },
      },
    } } },
  };
}
export function normalizeLocalDraft(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'paragraphs,questions,title'
    || !Array.isArray(value.paragraphs) || value.paragraphs.length !== 4
    || value.paragraphs.some(paragraph => typeof paragraph !== 'string' || /[\r\n]/.test(paragraph))) throw new Error('invalid_model_json');
  return validateDraft({ title: value.title, article: value.paragraphs.join('\n\n'), questions: value.questions });
}
export async function readLocalCompletion(response) {
  if (!response.body) throw new Error('empty_response');
  const decoder = new TextDecoder(); let pending = '', content = '', size = 0, finished = false, done = false;
  for await (const chunk of response.body) {
    // SSE repeats metadata for every token; keep a separate bound on the actual text below.
    size += chunk.length; if (size > 1024 * 1024) throw new Error('response_too_large');
    pending += decoder.decode(chunk, { stream: true });
    for (;;) {
      const newline = pending.indexOf('\n'); if (newline < 0) break;
      const line = pending.slice(0, newline).trim(); pending = pending.slice(newline + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim(); if (data === '[DONE]') { done = true; break; }
      let item; try { item = JSON.parse(data); } catch { throw new Error('invalid_response_json'); }
      if (!Array.isArray(item.choices) || item.choices.length !== 1) throw new Error('incomplete_inference');
      const choice = item.choices[0];
      if (typeof choice.delta?.content === 'string') content += choice.delta.content;
      if (content.length > 12000) throw new Error('response_too_large');
      if (choice.finish_reason) { if (choice.finish_reason !== 'stop') throw new Error('incomplete_inference'); finished = true; }
    }
    if (done) break;
  }
  if (!done || !finished || !content) throw new Error('incomplete_inference');
  try { return JSON.parse(content); } catch { throw new Error('invalid_model_json'); }
}
export async function generateValidatedDraft(messages, infer, progress = () => {}) {
  let current = messages;
  // At most two local CPU completions; no paid API, unbounded repair loop, or discarded drafts on disk.
  for (let attempt = 0; attempt < 2; attempt++) {
    progress(attempt === 0 ? 'inference' : 'inference_revision');
    const candidate = await infer(current);
    try { return normalizeLocalDraft(candidate); }
    catch (error) {
      if (attempt !== 0 || !['invalid_draft', 'invalid_model_json'].includes(error.message)) throw error;
      const measured = Array.isArray(candidate?.paragraphs) ? wordCount(candidate.paragraphs.filter(value => typeof value === 'string').join(' ')) : 0;
      current = [...messages, { role: 'assistant', content: JSON.stringify(candidate) }, { role: 'user', content: `Revise this draft once. Its article actually contains ${measured} English words. It must contain 270–350 words, target 320. Write four complete paragraphs of around 80 words each, adding concrete actions, dialogue or relevant reflections when more detail is needed. Keep a coherent natural story, use only English, and keep exactly three distinct full questions ending in question marks. Return the same title, paragraphs, questions JSON format.` }];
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
    return await generateValidatedDraft(messages, async inferenceMessages => {
      const response = await fetch(`${base}/v1/chat/completions`, { method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(localInferenceBody(inferenceMessages)),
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
    sha256: createHash('sha256').update(JSON.stringify(draft)).digest('hex') };
}
async function main() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REPOSITORY !== 'Felix-Zuo/six-sigma-study-app'
    || !['refs/heads/main', 'refs/heads/feat/fly-view-personal-learning-090'].includes(process.env.GITHUB_REF)
    || !['schedule', 'push', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME)) throw new Error('untrusted_workflow_context');
  const date = process.env.FLY_READING_DATE || shanghaiDate(new Date(Date.now() + (process.env.GITHUB_EVENT_NAME === 'push' ? 86_400_000 : 0))); validateDate(date);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'fly-reading-'));
  try { console.log(JSON.stringify(await runPreparation({ date, directory, progress: stage => console.log(JSON.stringify({ stage })) }))); }
  finally {
    const resolved = path.resolve(directory);
    if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('fly-reading-')) await fs.rm(resolved, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(JSON.stringify(safeFailure(error))); process.exitCode = 1; });
}
