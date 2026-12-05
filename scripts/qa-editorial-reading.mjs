import assert from 'node:assert/strict';
import {editorialStockPath,takeEditorialReading,refillEditorialReading} from '../server/editorial-reading.mjs';
const fixture = n => ({title:'Practice lesson '+n,article:Array.from({length:4},(_,j)=>Array.from({length:70},(_,k)=>'word'+String.fromCharCode(97+(j+k+n)%26)).join(' ')+'.').join('\n\n'),questions:['What happened in the passage?','Have you ever been there?','Why do you think this matters?']});
const records=new Map([[editorialStockPath,{value:[fixture(0),fixture(1)]}]]);
let version=0;
const store={async readJson(k){return records.get(k)},async createJson(k,value){
  if(records.has(k))return {...records.get(k),created:false};
  const item={value,etag:String(++version)};records.set(k,item);return {...item,created:true};
},async replaceJson(k,value,etag){
  if(records.get(k)?.etag!==etag)return {replaced:false};
  records.set(k,{value,etag:String(++version)});return {replaced:true};
}};
const materials=new Map(),articles={async get(k){return materials.get(k)||null},async put({material,baseRevision}){assert.equal(baseRevision,0);if(materials.has(material.id))throw Error('exists');materials.set(material.id,material)}};
const take=(date,time='07:30')=>takeEditorialReading({date,now:new Date(date+'T'+time+':00+08:00'),store,articles});
assert.equal(await take('2026-12-04','07:29'),null);
const [a,b]=await Promise.all([take('2026-12-04'),take('2026-12-04')]);assert.equal(a.id,b.id);assert.equal(a.textEn,b.textEn);
const next=await take('2026-12-05');assert.notEqual(next.textEn,a.textEn);assert.equal(await take('2026-12-06'),null);
materials.set('daily-reading-2026-12-07',{id:'daily-reading-2026-12-07',deletedAt:'deleted'});assert.ok((await take('2026-12-07')).deletedAt);
// The private archive stays intact; one verified spare per target night can fill a used slot.
const refill=(date,today,draft)=>refillEditorialReading({date,today,store,draft});
assert.equal((await refill('2026-12-07','2026-12-06')).status,'prepare');
await assert.rejects(refill('2026-12-07','2026-12-06',fixture(0)),/Repeated/);
const racing=await Promise.all([refill('2026-12-07','2026-12-06',fixture(4)),refill('2026-12-07','2026-12-06',fixture(5))]);
assert.equal(racing.filter(result=>result.created).length,1);
assert.equal((await refill('2026-12-07','2026-12-06')).status,'ready');
assert.equal(records.get(editorialStockPath).value.length,2);
const replacement=await take('2026-12-08');assert.ok(replacement);assert.notEqual(replacement.textEn,a.textEn);
await refill('2026-12-10','2026-12-09',fixture(6));
assert.equal(records.get('daily-editorial/refill-slots/0.json').value.refilledFor,'2026-12-10');
console.log('PASS: private emergency stock supports gated delivery, automatic replenishment, retries and concurrent writers without publishing a spare early.');
