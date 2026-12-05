const dayMs = 86_400_000;
export const learningDayIndex = day => Math.max(0, Math.floor((Date.parse(day) - Date.parse('2026-12-02')) / dayMs));

// Read six earlier device aggregates and reuse the current one. A failed historical
// read is explicitly unknown and cannot suppress today's usable report.
export async function learningWeek(activity, current) {
  const previous = await Promise.all(Array.from({length: 6}, async (_, index) => {
    const day = new Date(Date.parse(current.day) - (6 - index) * dayMs).toISOString().slice(0,10);
    try { return await activity.get(day); }
    catch { return {day, totals:null, devices:[], unavailable:true}; }
  }));
  return [...previous, current];
}

export function weeklyReportLines(summaries) {
  const observed = summaries.filter(day => day.devices.length && day.totals);
  const lines = ['近七天学习回顾', `本周有 ${observed.length} 天取得设备快照。以下只统计这些设备实际观测到的部分。`];
  let attempts = 0, difficult = 0;
  for (const {day, devices, totals, unavailable} of summaries) {
    if (!devices.length || !totals) {
      lines.push(day + (unavailable ? '　暂未读到统计。' : '　没有同步快照，学习量未知。'));
      continue;
    }
    const ratingCount = kind => Object.values(totals.reviews[kind]).reduce((sum, n) => sum + n, 0);
    attempts += ratingCount('word') + ratingCount('phrase');
    difficult += ['word','phrase'].reduce((sum, kind) => sum + totals.reviews[kind].again + totals.reviews[kind].fuzzy, 0);
    lines.push(`${day}　阅读接触 ${totals.visibleEnglishWordPositions} 个词位，单词复习 ${ratingCount('word')} 次，短语复习 ${ratingCount('phrase')} 次。`);
  }
  if (observed.length < 2 || attempts < 4) {
    lines.push('下周先维持当前篇幅和四周计划的题材轮换。可比较的复习记录还少，暂不调整难度。');
  } else if (difficult * 2 >= attempts) {
    lines.push(`这几天的 ${attempts} 次自评中有 ${difficult} 次模糊或忘记。下周优先复现有记录的难点，先从较短的文章练起。`);
  } else {
    lines.push(`这几天有 ${attempts} 次复习自评，其中 ${difficult} 次模糊或忘记。下周保持当前篇幅，把熟悉的表达换到一个新场景里再试。`);
  }
  return lines;
}
