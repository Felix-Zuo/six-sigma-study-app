import { randomUUID } from 'node:crypto';
import { createPersonalObjectStore } from './personal-object-store.mjs';
import { createPersonalRepository } from './personal-repository.mjs';
import { createLearningActivityStore, createLearningActivityRepository } from './learning-activity-store.mjs';
import { activityDay, shanghaiDay } from './learning-activity-schema.mjs';
import { ApiError, validatePersonalMaterial } from './personal-material.mjs';
import { publicReadingPhrases } from './reading-phrase-cards.mjs';
import { draftMaterial } from '../scripts/daily-learning.mjs';
import { learningDayIndex, learningWeek } from './weekly-learning.mjs';

// Deliberately not configurable by a request, personal API key, or paid fallback.
export const CLOUD_READING_MODEL = 'nvidia/nemotron-3.5-lightning-free';
const PROVIDER = 'nvidia';
const GATEWAY = 'https://ai-gateway.vercel.sh/v1';
const DAILY_ATTEMPTS = 3;
const LEASE_MS = 120_000;
const PUBLIC_TOPICS = ['small changes in daily routines', 'a misunderstanding between friends', 'learning a practical skill', 'making time for a shared activity', 'a useful conversation at work', 'choosing how to spend a free afternoon', 'adapting to an unexpected change', 'noticing small details in a familiar place', 'sharing responsibility in a group', 'balancing convenience and personal priorities', 'finding a new use for an everyday object', 'asking for and using constructive feedback'];
const WEEKS = [
  { focus: 'personal narrative and clear sequence', expressions: ['at the time', 'play it by ear', 'looking back', 'come in handy', 'before I knew it', 'after a while', 'one thing led to another', 'it turned out that'] },
  { focus: 'cause, contrast, and everyday workplace communication', expressions: ['as a result', 'follow up on', 'when it comes to', 'bring up', 'keep things on track', 'get the point across', 'on the same page', 'work out'] },
  { focus: 'comparison, concession, and thoughtful IELTS opinions', expressions: ['for one thing', 'on the other hand', 'to some extent', 'that said', 'at the same time', 'in the long run', 'take into account', 'weigh the options'] },
  { focus: 'transfer familiar expressions into a fresh setting and spontaneous retelling', expressions: ['make room for', 'take a step back', 'keep in mind', 'beyond that', 'put it into practice', 'build on', 'make the most of', 'get used to'] },
];
const dayBefore = day => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
const wordCount = text => (text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []).length;
const pending = (id, code, message) => ({ materialId: id, status: 'pending', created: false, code, message });
const existing = material => ({ materialId: material.id, status: material.deletedAt ? 'deleted' : 'ready', created: false,
  ...(material.deletedAt ? { code: 'material_deleted', message: '已保留删除选择，不会重新生成。' } : {}) });

/** Derive a public lesson brief locally. No strings from activity or private content escape. */
export function cloudReadingBrief(date, summary, previousReading, history = [summary]) {
  activityDay(date);
  const offset = learningDayIndex(date);
  const week = WEEKS[Math.floor(offset / 7) % WEEKS.length];
  const samples = history.filter(day => day?.devices?.length).map(day =>
    ['word', 'phrase'].flatMap(kind => ['again', 'fuzzy', 'remembered'].map(key => day.totals?.reviews?.[kind]?.[key]))
  ).filter(counts => counts.every(value => Number.isSafeInteger(value) && value >= 0));
  const reviews = samples.flat().reduce((sum, value) => sum + value, 0);
  const difficult = samples.reduce((sum, counts) => sum + counts[0] + counts[1] + counts[3] + counts[4], 0);
  const lighter = reviews >= 4 && difficult / reviews >= .5;
  const start = offset % week.expressions.length;
  const previous = new Set((previousReading?.deletedAt ? [] : previousReading?.terms ?? [])
    .map(card => String(card.term).trim().toLowerCase()));
  const familiar = publicReadingPhrases.filter(phrase => previous.has(phrase.toLowerCase()));
  const reviewCount = lighter ? 2 : 1;
  const review = familiar.length ? Array.from({length: Math.min(reviewCount, familiar.length)},
    (_, index) => familiar[(start + index) % familiar.length]) : [];
  // Select canonical, public phrases only. Raw private vocabulary, notes and examples stay in the database.
  const flagged = new Set((summary?.devices ?? []).flatMap(device => device.focusTerms ?? [])
    .filter(item => item.evidence === 'fsrs-self-rating' && ['again', 'fuzzy'].includes(item.state))
    .map(item => String(item.term).trim().toLowerCase()));
  const duePractice = publicReadingPhrases.filter(phrase => flagged.has(phrase.toLowerCase())).slice(0, 2);
  const practice = [...new Set([...duePractice, ...review, ...Array.from({ length: week.expressions.length },
    (_, index) => week.expressions[(start + index) % week.expressions.length])])].slice(0, 4);
  return { level: 'B2–C1', style: 'natural American English', topic: PUBLIC_TOPICS[offset % PUBLIC_TOPICS.length], focus: week.focus,
    targetWords: lighter ? '270–290' : '300–330', expressions: practice };
}

// Both the server and hosted runner derive the same lesson from the same private evidence.
export async function loadReadingBrief(date, activity, repository) {
  const prior = dayBefore(date);
  const [summary, reading] = await Promise.all([activity.get(prior), repository.get('daily-reading-' + prior)]);
  const weekday = new Date(date).getUTCDay();
  const reviewWeek = weekday === 0 || weekday === 6 || learningDayIndex(date) % 7 === 0;
  return cloudReadingBrief(date, summary, reading, reviewWeek ? await learningWeek(activity, summary) : [summary]);
}

function zero(value) { return (typeof value === 'number' || typeof value === 'string' && /^0(?:\.0+)?$/.test(value)) && Number(value) === 0; }
function allZeroPricing(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length) return false;
  return Object.values(value).every(item => item && typeof item === 'object' ? allZeroPricing(item) : zero(item));
}
export function verifyFreeReadingModel(catalog, details) {
  const model = Array.isArray(catalog?.data) ? catalog.data.find(item => item.id === CLOUD_READING_MODEL) : undefined;
  const data = details?.data;
  if (!model || model.type !== 'language' || !zero(model.pricing?.input) || !zero(model.pricing?.output) || !allZeroPricing(model.pricing)
    || data?.id !== CLOUD_READING_MODEL || !Array.isArray(data.endpoints)) return false;
  const endpoints = data.endpoints.filter(endpoint => endpoint.provider_name === PROVIDER);
  // Restrict routing to this exact provider; reject unknown or tiered nonzero fees.
  return endpoints.length > 0 && endpoints.every(endpoint => zero(endpoint.pricing?.prompt) && zero(endpoint.pricing?.completion)
    && allZeroPricing(endpoint.pricing) && endpoint.supported_parameters?.includes('response_format'));
}

async function boundedJson(response, maxBytes) {
  if (!response.body) throw new Error('Empty response');
  const reader = response.body.getReader(); const chunks = []; let bytes = 0;
  try {
    for (;;) { const { value, done } = await reader.read(); if (done) break; bytes += value.byteLength;
      if (bytes > maxBytes) { await reader.cancel(); throw new Error('Response limit'); } chunks.push(value); }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function requestBody(brief) {
  return {
    model: CLOUD_READING_MODEL, stream: false, max_tokens: 1500, temperature: .75,
    reasoning: { effort: 'none' },
    providerOptions: { gateway: { only: [PROVIDER], order: [PROVIDER], models: [] } },
    response_format: { type: 'json_schema', json_schema: { name: 'original_daily_reading', strict: true, schema: {
      type: 'object', additionalProperties: false, required: ['title', 'article', 'questions'], properties: {
        title: { type: 'string' }, article: { type: 'string' }, questions: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'string' } },
      },
    } } },
    messages: [
      { role: 'system', content: 'Write an original English reading passage for an adult learner. It is practice, never an official IELTS test. Use natural American English at B2–C1: clear, concrete, varied, and idiomatic, never simplified to B1. Do not copy a published work, claim research statistics, invent facts about the learner, mention their identity, or diagnose ability. A fictional narrator is allowed. Return only JSON with title, article, questions. The article must contain 270–350 English words in 3–6 paragraphs, no headings or exercises inside the article. Use the supplied public expressions naturally, without explanations or forced repetition. Exactly three questions follow separately: 1 a factual comprehension question answerable from the passage; 2 an open question inviting the reader to recall their own experience; 3 a question asking for an opinion and reasons. Each ends with a question mark. English only. No translation, answers, glosses, word list, scoring, or additional fields.' },
      { role: 'user', content: JSON.stringify(brief) },
    ],
  };
}

function validatedDraft(data, date, timestamp) {
  if (!data || data.model !== CLOUD_READING_MODEL || !Array.isArray(data.choices) || data.choices.length !== 1
    || data.choices[0].finish_reason !== 'stop' || typeof data.choices[0].message?.content !== 'string') throw new Error('Invalid completion');
  const content = data.choices[0].message.content.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/, '$1');
  return validateReadingDraft(JSON.parse(content),date,timestamp);
}
export function validateReadingDraft(draft,date,timestamp) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft) || Object.keys(draft).sort().join(',') !== 'article,questions,title'
    || typeof draft.article !== 'string' || wordCount(draft.article) < 270 || wordCount(draft.article) > 350
    || draft.article.trim().split(/\n\s*\n/).length < 3 || draft.article.trim().split(/\n\s*\n/).length > 6
    || !Array.isArray(draft.questions) || draft.questions.some(question => typeof question !== 'string' || question.length > 400)) throw new Error('Invalid draft');
  const material = draftMaterial('article', date, draft, timestamp);
  return validatePersonalMaterial({ ...material, summary: `原创 AI 晨读练习（非真题） · ${date} · ${wordCount(draft.article)} words · B2–C1` });
}

async function reserveAttempt(store, today, date, now) {
  for (let slot = 1; slot <= DAILY_ATTEMPTS; slot++) {
    const pathname = `cloud-reading-budget/${today}/attempt-${slot}.json`;
    const previous = await store.readJson(pathname);
    if (previous) {
      if (previous.value?.schemaVersion !== 1 || !['running', 'finished'].includes(previous.value.status)
        || !Number.isFinite(Date.parse(previous.value.startedAt))) throw new Error('Invalid budget record');
      if (previous.value.status === 'running' && now.getTime() - Date.parse(previous.value.startedAt) < LEASE_MS) return { busy: true };
      continue;
    }
    const value = { schemaVersion: 1, date, owner: randomUUID(), startedAt: now.toISOString(), status: 'running' };
    const made = await store.createJson(pathname, value);
    if (!made.created) return { busy: true };
    return { pathname, value, etag: made.etag };
  }
  return { exhausted: true };
}

/** Called only by a server-authenticated preparation route/cron, never by GET /materials.
 * Runtime OIDC: https://vercel.com/docs/ai-gateway/authentication-and-byok/oidc
 * Provider pinning: https://vercel.com/docs/ai-gateway/models-and-providers/provider-options
 * Price evidence is fetched afresh before every generation. No inference is attempted locally.
 */
export async function ensureCloudReading({ date, env = process.env, request, clock = () => new Date(),
  storeFactory = createPersonalObjectStore, activityStoreFactory = createLearningActivityStore,
  fetchImpl = fetch, timeoutMs = 45_000,
} = {}) {
  const now = clock(); const today = shanghaiDay(now); activityDay(date);
  const next = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  if (date !== today && date !== next) throw new ApiError(400, 'invalid_reading_date', '仅可准备北京时间今天或明天的晨读。');
  const id = `daily-reading-${date}`;
  const signal = AbortSignal.any([...(request?.signal ? [request.signal] : []), AbortSignal.timeout(Math.max(1, Math.min(45_000, timeoutMs)))]);
  const store = storeFactory({ env, signal }); const repository = createPersonalRepository(store);
  let reservation;
  let stage = 'storage';
  try {
    const stored = await repository.get(id); if (stored) return existing(stored);
    // The deployed invocation header is rotated by Vercel. Never use a personal
    // Gateway/provider key, stale process token, or a credential supplied in JSON.
    const oidc = env.VERCEL === '1' ? request?.headers?.get('x-vercel-oidc-token') : null;
    if (typeof oidc !== 'string' || oidc.length < 32 || oidc.length > 16_384 || /\s/.test(oidc)) return pending(id, 'oidc_unavailable', '云端生成身份尚未可用，晨读待准备。');
    stage = 'activity';
    const activity = createLearningActivityRepository(activityStoreFactory({ env, signal }), () => now);
    const brief = await loadReadingBrief(date, activity, repository);
    stage = 'pricing';
    const publicGet = async pathname => {
      const response = await fetchImpl(`${GATEWAY}${pathname}`, { method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit', signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Catalog unavailable');
      return boundedJson(response, 8_000_000);
    };
    const [catalog, endpoints] = await Promise.all([publicGet('/models'), publicGet(`/models/${CLOUD_READING_MODEL}/endpoints`)]);
    if (!verifyFreeReadingModel(catalog, endpoints)) return pending(id, 'free_model_unverified', '暂未确认零费用模型可用，晨读待准备。');
    stage = 'storage';
    const winner = await repository.get(id); if (winner) return existing(winner);
    reservation = await reserveAttempt(store, today, date, now);
    if (reservation.busy) return pending(id, 'generation_in_progress', '晨读正在准备，稍后自动检查。');
    if (reservation.exhausted) return pending(id, 'attempts_exhausted', '今天的自动备稿尝试已用完，已有文章仍可阅读。');
    stage = 'gateway';
    const response = await fetchImpl(`${GATEWAY}/chat/completions`, { method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
      headers: { Authorization: `Bearer ${oidc}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(requestBody(brief)) });
    if (!response.ok) return pending(id, [401, 402, 403].includes(response.status) ? 'gateway_eligibility' : 'gateway_unavailable',
      [401, 402, 403].includes(response.status) ? '云端模型使用资格尚未就绪，晨读待准备；不会改用付费模型。' : '零费用模型暂不可用，晨读待准备。');
    stage = 'draft';
    const material = validatedDraft(await boundedJson(response, 80_000), date, now.toISOString());
    stage = 'storage';
    // Manual drafts and tombstones always win, including arrivals during inference.
    const latest = await repository.get(id); if (latest) return existing(latest);
    try { await repository.put({ material, baseRevision: 0 }); }
    catch (error) { const committed = await repository.get(id); if (committed) return existing(committed); throw error; }
    const confirmed = await repository.get(id);
    if (!confirmed) throw new Error('Missing saved draft');
    return { ...existing(confirmed), created: confirmed.textEn === material.textEn && !confirmed.deletedAt };
  } catch {
    const code = signal.aborted ? 'generation_timeout' : ({ storage: 'storage_unavailable', activity: 'activity_unavailable', pricing: 'free_model_unverified', gateway: 'gateway_unavailable', draft: 'invalid_draft' }[stage]);
    return pending(id, code, ({ generation_timeout: '晨读准备超时，已有文章仍可阅读。', storage_unavailable: '晨读保存尚未确认，稍后会先检查已保存内容。', activity_unavailable: '复习记录暂不可读取，晨读暂缓准备。', free_model_unverified: '暂未确认零费用模型可用，晨读待准备。', gateway_unavailable: '零费用模型暂不可用，晨读待准备。', invalid_draft: '备稿未通过正文与题目检查，尚未发布。' })[code]);
  } finally {
    if (reservation?.pathname) {
      // A failed cleanup keeps the short lease and consumes its daily attempt;
      // it can never create unlimited retries or overwrite a newer reservation.
      try { await store.replaceJson(reservation.pathname, { ...reservation.value, status: 'finished' }, reservation.etag); } catch { /* Retry is bounded by the durable attempt slot. */ }
    }
  }
}
