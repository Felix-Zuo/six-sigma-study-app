import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, CalendarDays, FileText, RefreshCw } from 'lucide-react';
import { fetchPersonalMaterialById, requestDailyLearningReport, PersonalSyncError, subscribePersonalSyncStatus } from '../lib/personalSync';
import { syncLearningActivity } from '../lib/learningActivitySync';
import type { PersonalMaterial } from '../lib/personalLibrary';
import './DailyLearning.css';

type DailyKind = 'article' | 'report' | 'plan';
export type DailyLearningRequest = { kind: 'article' | 'report'; date: string; requestId: number };
export const dailyLearningCancelOpenEvent = 'fly-view-cancel-daily-open';
export function dailyLearningDate(now = new Date()): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
export function dailyLearningMaterialId(kind: DailyKind, date: string): string {
  return kind === 'plan' ? 'fly-learning-plan-v1' : `daily-${kind === 'article' ? 'reading' : 'report'}-${date}`;
}
export function dailyLearningReleaseTime(kind: 'article' | 'report', date: string): number {
  return Date.parse(`${date}T${kind === 'article' ? '07:30' : '16:30'}:00+08:00`);
}
type Entry = { phase: 'loading' | 'waiting' | 'not-connected' | 'offline' | 'error' | 'ready'; message?: string; material?: PersonalMaterial };
type Opening = { id: string; date: string; historical: boolean; cancelled: boolean; controller: AbortController };
type Props = {
  materials: PersonalMaterial[];
  request: DailyLearningRequest | null;
  onRequestHandled: (requestId: number) => void;
  onOpen: (material: PersonalMaterial) => void;
  onSettings: () => void;
};

export function DailyLearning(props: Props) {
  const [clock, setClock] = useState(() => Date.now());
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [openingId, setOpeningId] = useState('');
  const [notice, setNotice] = useState<DailyLearningRequest | null>(null);
  const [openingMessage, setOpeningMessage] = useState('');
  const callbacks = useRef(props); callbacks.current = props;
  const entriesRef = useRef(entries);
  const requests = useRef(new Map<string, { controller: AbortController; promise: Promise<PersonalMaterial | null> }>());
  const opening = useRef<Opening | null>(null);
  const generation = useRef(0);
  const today = dailyLearningDate(new Date(clock));
  const releaseWindow = clock < dailyLearningReleaseTime('article', today) ? 0 : clock < dailyLearningReleaseTime('report', today) ? 1 : 2;
  const update = useCallback((id: string, entry: Entry) => {
    entriesRef.current = { ...entriesRef.current, [id]: entry };
    setEntries(entriesRef.current);
  }, []);
  const local = useCallback((id: string) => {
    const stored = callbacks.current.materials.find(material => material.id === id && !material.deletedAt);
    const received = entriesRef.current[id]?.material;
    return received && (!stored || received.revision >= stored.revision) ? received : stored;
  }, []);

  const load = useCallback((id: string): Promise<PersonalMaterial | null> => {
    const current = requests.current.get(id);
    if (current) return current.promise;
    const epoch = generation.current;
    const controller = new AbortController();
    update(id, { phase: 'loading', material: local(id) });
    const promise = fetchPersonalMaterialById(id, { signal: controller.signal }).then(material => {
      if (generation.current !== epoch || controller.signal.aborted) return null;
      update(id, { phase: material ? 'ready' : 'waiting', ...(material ? { material } : {}) });
      return material;
    }).catch(error => {
      if (generation.current !== epoch || controller.signal.aborted) return null;
      const code = error instanceof PersonalSyncError ? error.code : 'storage';
      update(id, { phase: code === 'not-connected' || code === 'auth' || code === 'invalid-pairing' ? 'not-connected'
        : code === 'offline' ? 'offline' : 'error',
      message: error instanceof PersonalSyncError ? error.message : '材料暂未保存到本机，请检查存储后重试。' });
      return null;
    }).finally(() => {
      if (requests.current.get(id)?.controller === controller) requests.current.delete(id);
    });
    requests.current.set(id, { controller, promise });
    return promise;
  }, [local, update]);

  const cancelOpening = useCallback(() => {
    if (!opening.current) return false;
    opening.current.cancelled = true;
    opening.current.controller.abort();
    update(opening.current.id, { phase: 'waiting', message: '已取消打开，可重新查收。', material: local(opening.current.id) });
    opening.current = null;
    setOpeningId('');
    setOpeningMessage('已取消打开，可以继续选择今天的材料。');
    const request = callbacks.current.request;
    if (request) callbacks.current.onRequestHandled(request.requestId);
    return true;
  }, [local, update]);

  const open = useCallback(async (kind: DailyKind, date: string, historical = false, userRequestedReport = false) => {
    if (opening.current) { opening.current.cancelled = true; opening.current.controller.abort(); }
    const id = dailyLearningMaterialId(kind, date);
    const action: Opening = { id, date, historical, cancelled: false, controller: new AbortController() };
    opening.current = action;
    setOpeningId(id); setOpeningMessage('');
    const epoch = generation.current;
    try {
      await Promise.resolve(); // A cached notification may originate in an effect.
      if (action.cancelled || generation.current !== epoch) return;
      let material = local(id) ?? await load(id);
      if (action.cancelled || generation.current !== epoch) return;
      // Automatic refreshes and notification delivery never generate a report.
      // A deleted record is an error, not an empty GET, so cannot enter this path.
      if (!material && kind === 'report' && userRequestedReport && !historical
        && date === dailyLearningDate() && Date.now() >= dailyLearningReleaseTime('report', date)
        && entriesRef.current[id]?.phase === 'waiting') {
        update(id, { phase: 'loading' });
        await syncLearningActivity().catch(() => undefined);
        if (action.cancelled || generation.current !== epoch) return;
        try {
          await requestDailyLearningReport(date, { signal: action.controller.signal });
          if (action.cancelled || generation.current !== epoch) return;
          material = await load(id);
        } catch (error) {
          if (action.cancelled || generation.current !== epoch) return;
          update(id, { phase: 'error', message: error instanceof PersonalSyncError ? error.message : '日报暂未送达，请稍后重试。' });
        }
      }
      if (action.cancelled || generation.current !== epoch) return;
      if (kind !== 'plan' && !historical && date !== dailyLearningDate()) {
        setOpeningMessage('日期已更新，下面已切换为今天的学习材料。请重新选择。');
        setClock(Date.now());
        return;
      }
      if (material && material.id === id && !material.deletedAt) callbacks.current.onOpen(material);
    } finally {
      if (opening.current === action) { opening.current = null; setOpeningId(''); }
    }
  }, [load, local, update]);

  // Refresh on Shanghai midnight, release boundaries, resume and reconnection.
  // Every slot has its own request; a slow report never blocks the article.
  useEffect(() => {
    const refresh = () => { setClock(Date.now()); const day = dailyLearningDate();
      for (const kind of ['article', 'report', 'plan'] as const) void load(dailyLearningMaterialId(kind, day)); };
    const tick = () => setClock(Date.now());
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    const back = (event: Event) => { if (cancelOpening()) event.preventDefault(); };
    const timer = window.setInterval(tick, 15_000);
    window.addEventListener('online', refresh); window.addEventListener('focus', refresh);
    window.addEventListener(dailyLearningCancelOpenEvent, back);
    window.addEventListener('popstate', back);
    document.addEventListener('visibilitychange', visible);
    const unsubscribe = subscribePersonalSyncStatus(status => { if (status.phase === 'synced' || status.phase === 'conflict') refresh(); });
    return () => {
      generation.current++;
      if (opening.current) { opening.current.cancelled = true; opening.current.controller.abort(); }
      opening.current = null;
      for (const pending of requests.current.values()) pending.controller.abort();
      requests.current.clear();
      clearInterval(timer); unsubscribe();
      window.removeEventListener('online', refresh); window.removeEventListener('focus', refresh);
      window.removeEventListener(dailyLearningCancelOpenEvent, back); window.removeEventListener('popstate', back);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [cancelOpening, load]);

  useEffect(() => {
    for (const kind of ['article', 'report', 'plan'] as const) void load(dailyLearningMaterialId(kind, today));
  }, [today, releaseWindow, load]);

  useEffect(() => {
    const request = props.request;
    if (!request) return;
    setClock(Date.now());
    if (request.date !== dailyLearningDate()) {
      setNotice(request);
      callbacks.current.onRequestHandled(request.requestId);
      return;
    }
    setNotice(null);
    let disposed = false;
    const work = open(request.kind, request.date);
    const action = opening.current;
    void work.finally(() => { if (!disposed) callbacks.current.onRequestHandled(request.requestId); });
    return () => {
      disposed = true;
      // A completed reminder must not cancel a later manual retry of the same ID.
      if (action && opening.current === action) { action.cancelled = true; action.controller.abort(); }
    };
  }, [props.request?.requestId, open]);

  const renderCard = (kind: 'article' | 'report') => {
    const id = dailyLearningMaterialId(kind, today);
    const entry = entries[id]; const material = local(id);
    const time = kind === 'article' ? '07:30' : '16:30';
    const label = kind === 'article' ? '今日原文' : '今日学习日报';
    const beforeRelease = clock < dailyLearningReleaseTime(kind, today);
    const state = material ? '已送达' : entry?.phase === 'loading' ? '正在查询'
      : entry?.phase === 'not-connected' ? '需连接个人空间' : entry?.phase === 'offline' ? '离线，尚未保存'
        : entry?.phase === 'error' ? '暂未确认送达' : beforeRelease ? `${time} 后可查看` : '待送达';
    const description = material ? material.title : entry?.message
      ?? (beforeRelease ? `北京时间 ${time} 后查询。` : '尚未收到这份内容，可以稍后重试。');
    return <article className="fv-daily-learning-card" data-daily-kind={kind} key={kind}>
      <div className="fv-daily-learning-card-top"><span>{kind === 'article' ? <BookOpen size={18}/> : <FileText size={18}/>}<strong>{label}</strong></span><small>{time}</small></div>
      <p className={`fv-daily-learning-state ${material ? 'is-delivered' : ''}`} role="status">{state}{material && <small> · 已保存在本机</small>}</p>
      <p className="fv-daily-learning-description">{description}</p>
      <div className="fv-daily-learning-actions">
        {material ? <button type="button" onClick={() => void open(kind, today)}>打开{kind === 'article' ? '原文' : '日报'}<ArrowUpRight size={17}/></button>
          : entry?.phase === 'not-connected' ? <button type="button" onClick={props.onSettings}>连接个人空间<ArrowUpRight size={17}/></button>
            : <button type="button" disabled={entry?.phase === 'loading'} onClick={() => void open(kind, today, false, kind === 'report')}>{entry?.phase === 'loading' ? '正在查收…' : '查收并打开'}<RefreshCw size={15}/></button>}
        {material && <button type="button" className="fv-daily-learning-refresh" disabled={entry?.phase === 'loading'} aria-label={`刷新${label}`} onClick={() => void load(id)}><RefreshCw size={15}/></button>}
      </div>
      {material && entry?.phase === 'error' && <small className="fv-daily-learning-hint">更新暂未完成，当前可读本机版本。</small>}
    </article>;
  };
  const planId = dailyLearningMaterialId('plan', today);
  const plan = local(planId); const planState = entries[planId];
  const oldId = notice && dailyLearningMaterialId(notice.kind, notice.date);
  return <section className="fv-daily-learning" aria-label="每日学习" data-daily-date={today}>
    <header><div><span>DAILY LEARNING</span><h2>今天的学习</h2></div><time dateTime={today}>{today.slice(5).replace('-', '月')}日<small>北京时间</small></time></header>
    {notice && <div className="fv-daily-learning-notice" role="status">
      <p>{notice.date < today ? `这是一条 ${notice.date} 的旧提醒，下面显示今天的安排。` : `这条提醒的日期是 ${notice.date}，尚未到日期。下面显示今天的安排。`}</p>
      <div>{notice.date < today && <button type="button" disabled={openingId === oldId} onClick={() => void open(notice.kind, notice.date, true)}>查看 {notice.date} 的{notice.kind === 'article' ? '原文' : '日报'}</button>}<button type="button" onClick={() => { setNotice(null); void open(notice.kind, today, false, notice.kind === 'report'); }}>查看今天</button><button type="button" aria-label="关闭旧提醒提示" onClick={() => setNotice(null)}>关闭</button></div>
      {oldId && entries[oldId] && !local(oldId) && <p>{entries[oldId].message || (entries[oldId].phase === 'loading' ? '正在查收这份历史材料…' : '这份历史材料暂未送达，可以稍后重试。')}</p>}
    </div>}
    <div className="fv-daily-learning-grid">{renderCard('article')}{renderCard('report')}</div>
    <div className="fv-daily-learning-plan">
      <CalendarDays size={21}/><div><strong>学习计划与下次练习目标</strong><span>{plan ? plan.title : planState?.message || '查看当前安排，确定下一步练什么。'}</span></div>
      <button type="button" disabled={!plan && planState?.phase === 'loading'} onClick={() => planState?.phase === 'not-connected' && !plan ? props.onSettings() : void open('plan', today)}>{plan ? '查看计划' : planState?.phase === 'not-connected' ? '去连接' : planState?.phase === 'loading' ? '查询中…' : '查收计划'}<ArrowUpRight size={16}/></button>
    </div>
    {planState?.phase === 'waiting' && !plan && <p className="fv-daily-learning-hint" role="status">学习计划尚未送达，可稍后查收。</p>}
    {(openingId || openingMessage) && <div className="fv-daily-learning-opening" role="status">{openingId ? '正在载入指定材料，成功保存后将打开。' : openingMessage}{openingId && <button type="button" onClick={cancelOpening}>取消打开</button>}</div>}
  </section>;
}
