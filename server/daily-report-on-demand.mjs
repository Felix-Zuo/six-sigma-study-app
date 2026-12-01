import { createBlobObjectStore } from './blob-material-store.mjs';
import { createPersonalRepository } from './personal-repository.mjs';
import { createLearningActivityStore, createLearningActivityRepository } from './learning-activity-store.mjs';
import { activityDay, shanghaiDay, SHANGHAI_OFFSET } from './learning-activity-schema.mjs';
import { ApiError, materialDigest, validatePersonalMaterial } from './personal-material.mjs';
import { authenticate, responseHeaders, readJsonRequest, jsonResponse, errorResponse } from './personal-http.mjs';

const beijingTime = value => new Date(Date.parse(value) + SHANGHAI_OFFSET).toISOString().slice(0, 19).replace('T', ' ');
const sumRatings = ratings => ratings.again + ratings.fuzzy + ratings.remembered;
const ratingText = (label, ratings) => `${label}：${sumRatings(ratings)} 次已保存自评（记得 ${ratings.remembered}、模糊 ${ratings.fuzzy}、忘记 ${ratings.again}）。`;

/** Deterministic evidence summary. No language-model call and no inference of inactivity. */
export function buildDailyReportMaterial({ date, summary, now }) {
  if (summary.day !== date || !Array.isArray(summary.devices)
    || (summary.devices.length > 0 && !summary.totals)) {
    throw new ApiError(503, 'activity_incomplete', '学习统计尚不完整，请稍后重试。');
  }
  const generatedAt = now.toISOString();
  const slot = Date.parse(`${date}T16:30:00+08:00`);
  const laterSnapshots = summary.devices.some(device => Date.parse(device.observedThroughAt) > slot);
  const lines = [
    `英语学习日报 · ${date}`,
    '',
    `生成时间：${beijingTime(generatedAt)}（北京时间）。`,
    `本次查询截止：${beijingTime(summary.cutoffAt)}（北京时间）；各设备实际采集起点与最后观测时间见下。`,
    '计划发布时间为 16:30；本次使用云端当时已经保存的学习统计自动生成。',
    laterSnapshots
      ? '含 16:30 之后的设备累计快照，无法拆出精确的 16:30 状态；以下按实际较晚观测时间报告，不冒充截至 16:30 的统计。'
      : '不将最后观测后的未知活动补算为零，也不将早于 16:30 的快照当成已完整覆盖到 16:30。',
    '',
    '可核实的记录',
  ];

  if (!summary.devices.length) {
    lines.push('云端尚无当天可用的设备统计。单词复习、短语复习、阅读接触和到期数量均为未知；不能据此判断你没有学习。');
  } else {
    const totals = summary.totals;
    lines.push(
      ratingText('单词复习', totals.reviews.word),
      ratingText('短语复习', totals.reviews.phrase),
      `阅读接触：${totals.readingContactSeconds} 秒；可见英文词位 ${totals.visibleEnglishWordPositions} 个。`,
      `接触的英文个人文章 ${totals.englishArticleCount} 篇、教材章节 ${totals.englishChapterCount} 章（至少有一处达标词位才计入；不是已读完数量，跨设备可能重复）。`,
      '阅读词位来自前台可见至少 4 秒的英文原文，按设备与当天去重；接触时间在无交互 90 秒后停止累计。它不是读完篇数、独立词汇量或理解率，多设备之间可能重复。',
      '记得、模糊、忘记是成功保存到 FSRS 的自评事件，不是客观答题正确率，也不包括不写入 FSRS 的巩固轮。',
      '这些是已同步记录的计数；零计数不等于当天没有学习。',
    );
  }

  lines.push('', '统计覆盖与未知');
  if (!summary.devices.length) lines.push('没有设备快照可用于确定今日采集区间。');
  summary.devices.forEach((device, index) => {
    lines.push(`设备 ${index + 1}：采集起点 ${beijingTime(device.coverageStartAt)}，最后观测 ${beijingTime(device.observedThroughAt)}；云端接收 ${beijingTime(device.receivedAt)}（均为北京时间）。`);
    if (Date.parse(device.observedThroughAt) > now.getTime()) lines.push(`设备 ${index + 1} 的观测时间晚于本次服务器时间，存在时钟偏差；不据此声称覆盖未来活动。`);
    if (device.vocabulary) {
      const vocabulary = device.vocabulary;
      lines.push(`设备 ${index + 1} 词本最后快照（${beijingTime(vocabulary.observedAt)}）：单词 ${vocabulary.words} 条、短语 ${vocabulary.phrases} 条；当时到期单词 ${vocabulary.dueWords} 条、短语 ${vocabulary.duePhrases} 条。`);
      if (device.vocabularyStaleAtCutoff) lines.push(`设备 ${index + 1} 的词本快照距查询截止已超过 15 分钟；新的设备心跳不代表词本已刷新，当前到期数仍未知。`);
    } else lines.push(`设备 ${index + 1} 没有词本快照，到期数量未知。`);
  });
  lines.push(
    `已同步设备 ${summary.coverage.deviceCount} 台；已知设备中当天没有快照的有 ${summary.missingDevices.length} 台。`,
    `最后观测早于查询截止 15 分钟的设备有 ${summary.coverage.staleDeviceCount} 台，其后活动未知。`,
    '仅覆盖已启用采集且成功同步的设备和记录。采集前、未启用、未同步、最后观测之后及其他设备的活动均未知；采集起止时间不是连续学习时长。',
    '到期数是各设备最后词本快照中的数量，不是日报生成时重新计算的剩余任务；不同设备可能保存同一词条，不能直接当作独立词汇总量。',
    '',
    '接下来的建议',
  );
  if (!summary.devices.length) {
    lines.push('打开「我的 → 学习记录同步」同步这台手机。今天还想练五分钟的话，读晨读的第一段，关掉原文，用自己的话讲一遍。');
  } else {
    const reviews = summary.totals.reviews;
    const uncertainWords = reviews.word.again + reviews.word.fuzzy;
    const uncertainPhrases = reviews.phrase.again + reviews.phrase.fuzzy;
    if (uncertainWords || uncertainPhrases) {
      lines.push(`已同步自评中，单词有 ${uncertainWords} 次、短语有 ${uncertainPhrases} 次选择模糊或忘记。下次可优先回看相应原句，再按实际感受复习；这些次数不代表互不重复的词条数。`);
    } else if (!sumRatings(reviews.word) && !sumRatings(reviews.phrase) && !summary.totals.readingContactSeconds && !summary.totals.visibleEnglishWordPositions
      && !summary.missingDevices.length && !summary.coverage.staleDeviceCount) {
      lines.push('这次同步覆盖的记录里，阅读和复习都是零。现在就给英语五分钟：打开晨读，读第一段，从词本挑一个表达，用它讲讲你今天做过的事。读完马上开口。');
    } else lines.push('留五分钟给下一轮：从当前到期列表挑一个词和一个短语，先遮住释义回想，再选一个放进自己的口语回答。');
    lines.push('本报告保留生成时的可核实快照。后续同步的数据不会被悄悄补进这份已有日报。');
  }

  return validatePersonalMaterial({
    id: `daily-report-${date}`, title: `英语学习日报 · ${date}`, category: 'general', kind: 'memo',
    textEn: '', textZh: lines.join('\n'), terms: [],
    summary: `自动统计日报 · ${date} · 生成于北京时间 ${beijingTime(generatedAt)} · 仅包含已同步的部分记录`,
    createdAt: generatedAt, updatedAt: generatedAt, revision: 1, source: 'desktop',
  });
}

function checkedDate(input, now) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).length !== 1 || !Object.hasOwn(input, 'date')) {
    throw new ApiError(400, 'invalid_report_date', '仅接受当天日期 YYYY-MM-DD。');
  }
  try { activityDay(input.date); }
  catch { throw new ApiError(400, 'invalid_report_date', '日报日期必须是有效的 YYYY-MM-DD。'); }
  if (input.date !== shanghaiDay(now)) throw new ApiError(409, 'not_today', '仅可生成北京时间当天的日报。');
  if (now.getTime() < Date.parse(`${input.date}T16:30:00+08:00`)) {
    throw new ApiError(409, 'not_due', '今日日报在北京时间 16:30 后开放查收。');
  }
  return input.date;
}

function existingResponse(material, headers, created = false) {
  if (material.deletedAt) throw new ApiError(409, 'material_deleted', '这份日报已删除，已保留你的删除选择。');
  return jsonResponse({ materialId: material.id, created }, 200, headers);
}

/** Zero heartbeats and vocabulary inventory alone are not evidence of learning. */
export function hasReportEvidence(summary) {
  if (!Array.isArray(summary?.devices) || !summary.devices.length || !summary.totals) return false;
  const totals = summary.totals;
  return [totals.readingContactSeconds, totals.visibleEnglishWordPositions,
    ...Object.values(totals.reviews?.word ?? {}), ...Object.values(totals.reviews?.phrase ?? {})]
    .some(value => Number.isFinite(value) && value > 0);
}

/** Authenticated automatic POST; list/GET never creates a report. */
export function createDailyReportHandler({
  env = process.env, storeFactory = createBlobObjectStore,
  activityStoreFactory = createLearningActivityStore, clock = () => new Date(),
} = {}) {
  return async request => {
    let headers = new Headers();
    try {
      headers = responseHeaders(request, env);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      authenticate(request, env);
      if (request.method !== 'POST') throw new ApiError(405, 'method_not_allowed', '日报生成仅接受经过鉴权的 POST 请求。');
      const now = clock();
      const date = checkedDate(await readJsonRequest(request), now);
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25000)]);
      const repository = createPersonalRepository(storeFactory({ env, signal }));
      const id = `daily-report-${date}`;
      const existing = await repository.get(id);
      if (existing) return existingResponse(existing, headers);
      const activity = createLearningActivityRepository(activityStoreFactory({ env, signal }), () => now);
      const summary = await activity.get(date);
      if (!hasReportEvidence(summary)) {
        // Do not permanently occupy the daily ID with an empty heartbeat report.
        const winner = await repository.get(id);
        if (winner) return existingResponse(winner, headers);
        return jsonResponse({ materialId: id, created: false, pending: true }, 202, headers);
      }
      const material = buildDailyReportMaterial({ date, summary, now });
      let result;
      try {
        // Immutable b0 claim is the commit point. Never overwrite an existing desktop/mobile report.
        result = await repository.put({ material, baseRevision: 0 });
      } catch (error) {
        // Concurrent writer or a lost acknowledgement: prefer the committed winner, including deletion.
        const winner = await repository.get(id);
        if (winner) return existingResponse(winner, headers);
        throw error;
      }
      const committed = await repository.get(id);
      if (!committed) throw new ApiError(503, 'report_unconfirmed', '日报尚未确认保存，请稍后重新查收。');
      return existingResponse(committed, headers, !result.idempotent && materialDigest(committed) === materialDigest(material));
    } catch (error) { return errorResponse(error, headers); }
  };
}
