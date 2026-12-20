export type DailyLearningKind = 'article' | 'report' | 'plan';
export function dailyLearningDate(now = new Date()): string { return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10); }
export function dailyLearningMaterialId(kind: DailyLearningKind, date: string): string { return kind === 'plan' ? 'fly-learning-plan-v1' : `daily-${kind === 'article' ? 'reading' : 'report'}-${date}`; }
