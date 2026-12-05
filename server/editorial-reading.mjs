import {createHash} from 'node:crypto';
import {validateReadingDraft} from './cloud-reading.mjs';
import {deliveryTime} from './daily-delivery.mjs';

export const editorialStockPath = 'daily-editorial/reserve-v1.json';
const week = 7 * 86400000;
const digestOf = draft => createHash('sha256').update(draft.article.trim()).digest('hex');
const usedPath = hash => 'daily-editorial/used/' + hash + '.json';

async function reserveSlots(store) {
  const original = (await store.readJson(editorialStockPath))?.value ?? [];
  if (!Array.isArray(original)) throw Error('Invalid editorial reserve');
  return Promise.all(Array.from({length: Math.max(5, original.length)}, async (_, index) => {
    const path = 'daily-editorial/refill-slots/' + index + '.json';
    const record = await store.readJson(path);
    return {path, record, draft: record?.value.draft ?? original[index]};
  }));
}

// Refill at most one slot per target date. The original reviewed archive is
// immutable. A claim made today remains usable by an interrupted delivery.
export async function refillEditorialReading({date, today, store, draft}) {
  const slots = await reserveSlots(store);
  if (slots.some(slot => slot.record?.value.refilledFor === date)) return {status:'ready',created:false};
  const claims = await Promise.all(slots.map(slot => slot.draft ? store.readJson(usedPath(digestOf(slot.draft))) : null));
  const vacant = slots.find((slot, index) => !slot.draft || (claims[index] && claims[index].value.date < today));
  if (!vacant) return {status:'ready',created:false};
  if (!draft) return {status:'prepare',created:false};
  validateReadingDraft(draft, date, new Date().toISOString());
  const hash = digestOf(draft);
  if (slots.some(slot => slot.draft && digestOf(slot.draft) === hash) || await store.readJson(usedPath(hash))) {
    throw Error('Repeated editorial draft');
  }
  const value = {refilledFor:date, draft};
  const result = vacant.record
    ? await store.replaceJson(vacant.path,value,vacant.record.etag)
    : await store.createJson(vacant.path,value);
  if (result.created || result.replaced) return {status:'ready',created:true};
  const winner = await store.readJson(vacant.path);
  if (winner?.value.refilledFor === date) return {status:'ready',created:false};
  throw Error('Editorial reserve changed; retry');
}

export async function takeEditorialReading({date,now,store,articles}) {
  const id = 'daily-reading-' + date;
  const existing = await articles.get(id);
  if (existing || now.getTime() < deliveryTime(id)) return existing;
  const stock = (await reserveSlots(store)).map(slot => slot.draft).filter(Boolean);
  if (!stock.length) return null;
  const first = Math.min(3, Math.max(0, Math.floor((Date.parse(date) - Date.parse('2026-12-02')) / week))) % stock.length;
  for (let i = 0; i < stock.length; i++) {
    const draft = stock[(first + i) % stock.length];
    const material = validateReadingDraft(draft,date,now.toISOString());
    const reservation = await store.createJson(usedPath(digestOf(draft)),{date});
    if (reservation.value.date !== date) continue;
    const current = await articles.get(id);
    if (current) return current;
    material.summary = material.summary.replace('原创 AI 晨读练习','精选晨读练习');
    try { await articles.put({material,baseRevision:0}); }
    catch (error) { const saved = await articles.get(id); if (saved) return saved; throw error; }
    const saved = await articles.get(id);
    if (!saved) throw Error('Editorial delivery unconfirmed');
    return saved;
  }
  return null;
}
