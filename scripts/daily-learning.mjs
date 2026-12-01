import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { publishMaterial, readPrivateConfig } from "./publish-personal-material.mjs";
import { readingPhraseCards } from "../server/reading-phrase-cards.mjs";
import { deliveryTime } from "../server/daily-delivery.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const planId = "fly-learning-plan-v1";
const official = "https://fly-view-personal.vercel.app";
const words = text => text.trim().match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? [];
const english = text => typeof text === "string" && /[A-Za-z]/.test(text) && !/[\u3400-\u9fff]/.test(text);

export function calendarDate(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) throw Error("日期须为有效的 YYYY-MM-DD。");
  return date;
}
export function deliveryId(kind, date) {
  calendarDate(date);
  if (kind === "plan") return planId;
  if (kind === "article" || kind === "report") return `daily-${kind === "article" ? "reading" : "report"}-${date}`;
  throw Error("类型须为 article、report 或 plan。");
}
export function draftMaterial(kind, date, draft, timestamp) {
  const id = deliveryId(kind, date);
  if (!draft || typeof draft !== "object") throw Error("稿件格式无效。");
  const base = {id, category: "general", terms: [], summary: "", createdAt: timestamp, updatedAt: timestamp, revision: 1, source: "desktop"};
  if (kind === "article") {
    const {title, article, questions} = draft;
    if (!english(title) || title.length > 160 || !english(article) || words(article).length < 220 || words(article).length > 400 ||
        !Array.isArray(questions) || questions.length !== 3 || !questions.every(q => english(q) && q.trim().endsWith("?")))
      throw Error("晨读需要英文标题、220–400词英文正文及三道英文口语题。");
    return {...base, terms: readingPhraseCards(article), title: title.trim(), kind: "article", category: "ielts", summary: `Daily reading · ${date} · ${words(article).length} words`,
      textZh: "", textEn: article.trim() + "\n\nIELTS Speaking Practice\n\n" + questions.map((q, i) => `${i+1}. ${q.trim()}`).join("\n\n")};
  }
  if (typeof draft.body !== "string" || !draft.body.trim()) throw Error("计划或日报正文为空。");
  return {...base, kind: "memo", title: kind === "plan" ? "我的四周英语学习计划" : `英语学习日报 · ${date}`, textZh: draft.body.trim(), textEn: ""};
}
async function getMaterial(config, id, includeScheduled = true) {
  const res = await fetch(official + "/api/materials?id=" + encodeURIComponent(id) + (includeScheduled ? "&includeScheduled=1" : ""), {headers: {Authorization: "Bearer " + config.token}, redirect:"error", cache:"no-store", signal:AbortSignal.timeout(30000)});
  if (!res.ok) throw Error(`读取个人空间失败（HTTP ${res.status}）。`);
  const {materials} = await res.json();
  if (!Array.isArray(materials) || materials.length > 1 || materials.some(m=>m.id!==id)) throw Error("个人空间返回了意外的记录。");
  return materials[0];
}
// Existing desktop schedules still call `publish report ... file`. Delegate
// that automatic report to the same provenance-aware server used by the cloud
// schedule; an AI-written placeholder must not win the ID and block late data.
export async function refreshDailyReport(config, date, fetchImpl = fetch) {
  const id = deliveryId('report', date);
  if (config.endpoint !== official) throw Error('个人空间地址与正式服务不一致。');
  const res = await fetchImpl(official + '/api/daily-report', {method:'POST',
    headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'},
    body:JSON.stringify({date}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
  if (!res.ok) throw Error(`阶段日报暂未确认保存（HTTP ${res.status}）；请重试，不要另写覆盖。`);
  const result = await res.json();
  if (result.materialId !== id || typeof result.created !== 'boolean' || result.pending) throw Error('阶段日报尚未确认保存。');
  return result;
}
export async function main(argv) {
  const [command, kind, date, file] = argv;
  const id = deliveryId(kind, date);
  const config = await readPrivateConfig(path.resolve(root,"../secrets/fly-view-cloud.json"));
  if (config.endpoint !== official) throw Error("个人空间地址与正式服务不一致。");
  if (command === "visible") {
    const live=await getMaterial(config,id,false);
    console.log(JSON.stringify({id,visible:Boolean(live&&!live.deletedAt),title:live?.deletedAt?null:live?.title??null,revision:live?.revision??null}));
    return;
  }
  const existing = await getMaterial(config,id);
  if (command === "context") {
    const [plan, previousReport] = await Promise.all([getMaterial(config,planId),getMaterial(config,deliveryId("report",before(date,1)))]);
    const recent = [];
    for(let start=1;start<=10;start+=3){
      const days=Array.from({length:Math.min(3,11-start)},(_,i)=>before(date,start+i));
      const readings=await Promise.all(days.map(day=>getMaterial(config,deliveryId("article",day))));
      readings.forEach((m,i)=>{if(m&&!m.deletedAt)recent.push({date:days[i],title:m.title,summary:m.summary,opening:m.textEn.slice(0,170)});});
    }
    const visibleAt = deliveryTime(id);
    console.log(JSON.stringify({date,id,existing:existing ? (existing.deletedAt ? "deleted" : "published") : null,visibleAt:visibleAt===null?null:new Date(visibleAt).toISOString(),
      plan:plan && !plan.deletedAt ? plan.textZh : null,recent,previousReport:previousReport&&!previousReport.deletedAt?previousReport.textZh:null}));
    return;
  }
  if(command !== "publish" || !file) throw Error("用法：context 类型 日期，或 publish 类型 日期 仓库外的私有稿件文件。");
  if(kind === 'report') {
    if(existing?.deletedAt){console.log(JSON.stringify({id,status:'previously-deleted',revision:existing.revision}));return;}
    await refreshDailyReport(config,date);
    const checked=await getMaterial(config,id,false);
    if(!checked || checked.deletedAt)throw Error('阶段日报保存后暂未读到，未确认送达。');
    console.log(JSON.stringify({id,status:'verified',revision:checked.revision,report:'server-stage-snapshot'}));
    return;
  }
  if(existing){console.log(JSON.stringify({id,status:existing.deletedAt?"previously-deleted":"already-published",revision:existing.revision}));return;}
  const source=await fs.realpath(path.resolve(file));
  const relative=path.relative(root,source);
  if(relative!==".." && !relative.startsWith(".."+path.sep) && !path.isAbsolute(relative)) throw Error("私人稿件请保存在代码仓库之外。");
  const material=draftMaterial(kind,date,JSON.parse((await fs.readFile(source,"utf8")).replace(/^\uFEFF/,"")),new Date().toISOString());
  try { await publishMaterial(config,{baseRevision:0,material}); }
  catch(error){
    const committed=await getMaterial(config,id);
    if(!committed)throw error;
    if(committed.deletedAt || committed.textEn!==material.textEn || committed.textZh!==material.textZh || committed.title!==material.title){
      console.log(JSON.stringify({id,status:committed.deletedAt?"previously-deleted":"existing-version-retained",revision:committed.revision}));
      return;
    }
  }
  const checked=await getMaterial(config,id);
  if(!checked || checked.deletedAt || checked.title!==material.title || checked.textEn!==material.textEn || checked.textZh!==material.textZh)throw Error("发布后回读与原稿不一致。");
  console.log(JSON.stringify({id,status:"verified",revision:checked.revision}));
}
function before(date,days){return new Date(Date.parse(date)-days*86400000).toISOString().slice(0,10);}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main(process.argv.slice(2)).catch(err=>{console.error("学习配送未完成。",err.message);process.exitCode=1;});
