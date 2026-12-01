import {createHash} from 'node:crypto';
import {validateReadingDraft} from './cloud-reading.mjs';
import {deliveryTime} from './daily-delivery.mjs';

export const editorialStockPath = 'daily-editorial/reserve-v1.json';
const week = 7 * 86400000;
export async function takeEditorialReading({date,now,store,articles}) {
  const id = 'daily-reading-' + date;
  const existing = await articles.get(id);
  if (existing || now.getTime() < deliveryTime(id)) return existing;
  const stock = (await store.readJson(editorialStockPath))?.value;
  if (!Array.isArray(stock) || !stock.length) return null;
  const first = Math.min(3, Math.max(0, Math.floor((Date.parse(date) - Date.parse('2026-12-02')) / week))) % stock.length;
  for (let i = 0; i < stock.length; i++) {
    const draft = stock[(first + i) % stock.length];
    const material = validateReadingDraft(draft,date,now.toISOString());
    const digest = createHash('sha256').update(draft.article.trim()).digest('hex');
    const reservation = await store.createJson('daily-editorial/used/'+digest+'.json',{date});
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
