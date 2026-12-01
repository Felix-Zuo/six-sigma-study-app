import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, FileText } from 'lucide-react';
import { dailyLearningDate, dailyLearningMaterialId, dailyLearningReleaseTime, fetchDailyLearningMaterial, subscribeDailyLearningSync, type DailyLearningKind, type DailyLearningEntry } from '../lib/dailyLearningSync';
import { listPersonalMaterials, type PersonalMaterial } from '../lib/personalLibrary';
import { mergeNativeBackgroundInbox } from '../lib/backgroundSyncBridge';
import { fetchPersonalMaterialById } from '../lib/personalSync';
import './DailyLearning.css';

export { dailyLearningDate, dailyLearningMaterialId, dailyLearningReleaseTime } from '../lib/dailyLearningSync';
type DatedRequest = { kind: 'article' | 'report'; date: string; requestId: number };
export type DailyLearningRequest = DatedRequest | { kind: 'material'; id: string; requestId: number };
export const dailyLearningCancelOpenEvent = 'fly-view-cancel-daily-open';
type Opening = { id: string; cancelled: boolean };
type Props = {
  materials: PersonalMaterial[];
  request: DailyLearningRequest | null;
  onRequestHandled: (requestId: number) => void;
  onOpen: (material: PersonalMaterial) => void;
  onSettings: () => void;
};

export function DailyLearning(props: Props) {
  const [clock, setClock] = useState(() => Date.now());
  const [entries, setEntries] = useState<Record<string, DailyLearningEntry>>({});
  const [openingId, setOpeningId] = useState('');
  const [notice, setNotice] = useState<DatedRequest | null>(null);
  const [openingMessage, setOpeningMessage] = useState('');
  const callbacks = useRef(props); callbacks.current = props;
  const opening = useRef<Opening | null>(null);
  const today = dailyLearningDate(new Date(clock));
  const local = (id: string) => props.materials.find(material => material.id === id && !material.deletedAt);
  const cancelOpening = useCallback(() => {
    if (!opening.current) return false;
    opening.current.cancelled = true; opening.current = null;
    setOpeningId(''); setOpeningMessage('已取消打开，可以继续阅读。');
    const request = callbacks.current.request;
    if (request) callbacks.current.onRequestHandled(request.requestId);
    return true;
  }, []);

  const openId = useCallback(async (id: string, date?: string, historical = false, kind?: DailyLearningKind) => {
    if (opening.current) opening.current.cancelled = true;
    const action: Opening = { id, cancelled: false }; opening.current = action;
    setOpeningId(id); setOpeningMessage('');
    try {
      await mergeNativeBackgroundInbox();
      if (action.cancelled) return;
      // Re-read durable storage: an old rendered card must not revive a deletion.
      const stored = (await listPersonalMaterials({ includeDeleted: true })).find(material => material.id === id);
      if (action.cancelled) return;
      if (stored?.deletedAt) { setOpeningMessage('这份材料已移除，可选择其他内容。'); return; }
      const material = stored ?? await (kind ? fetchDailyLearningMaterial(id) : fetchPersonalMaterialById(id));
      if (action.cancelled) return;
      if (date && kind !== 'plan' && !historical && date !== dailyLearningDate()) {
        setOpeningMessage('日期已更新，下面已切换为今天的学习材料。'); setClock(Date.now()); return;
      }
      if (material && material.id === id && !material.deletedAt) callbacks.current.onOpen(material);
      else setOpeningMessage('这份内容尚未收到，联网时会继续自动检查。');
    } catch (error) {
      if (!action.cancelled) setOpeningMessage(error instanceof Error ? error.message : '内容尚未收到，连接恢复后会再试。');
    } finally {
      if (opening.current === action) { opening.current = null; setOpeningId(''); }
    }
  }, []);
  const open = useCallback((kind: DailyLearningKind, date: string, historical = false) => openId(dailyLearningMaterialId(kind, date), date, historical, kind), [openId]);

  useEffect(() => {
    const tick = () => setClock(Date.now());
    const visible = () => { if (document.visibilityState === 'visible') tick(); };
    const back = (event: Event) => { if (cancelOpening()) event.preventDefault(); };
    const timer = window.setInterval(tick, 15_000);
    const unsubscribe = subscribeDailyLearningSync(setEntries);
    window.addEventListener('online', tick); window.addEventListener('focus', tick);
    window.addEventListener(dailyLearningCancelOpenEvent, back); window.addEventListener('popstate', back);
    document.addEventListener('visibilitychange', visible);
    return () => {
      if (opening.current) opening.current.cancelled = true;
      opening.current = null; clearInterval(timer); unsubscribe();
      window.removeEventListener('online', tick); window.removeEventListener('focus', tick);
      window.removeEventListener(dailyLearningCancelOpenEvent, back); window.removeEventListener('popstate', back);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [cancelOpening]);

  useEffect(() => {
    const request = props.request;
    if (!request) return;
    setClock(Date.now());
    if (request.kind !== 'material' && request.date !== dailyLearningDate()) { setNotice(request); callbacks.current.onRequestHandled(request.requestId); return; }
    setNotice(null);
    let disposed = false;
    const work = request.kind === 'material' ? openId(request.id) : open(request.kind, request.date); const action = opening.current;
    void work.finally(() => { if (!disposed) callbacks.current.onRequestHandled(request.requestId); });
    return () => { disposed = true; if (action && opening.current === action) action.cancelled = true; };
  }, [props.request?.requestId, open, openId]);

  const articleId = dailyLearningMaterialId('article', today);
  const article = local(articleId); const articleState = entries[articleId];
  const reportId = dailyLearningMaterialId('report', today);
  const report = local(reportId); const reportState = entries[reportId];
  const plan = local('fly-learning-plan-v1'); const planState = entries['fly-learning-plan-v1'];
  const unpaired = [articleState, reportState, planState].some(state => state?.phase === 'not-connected');
  const statusText = (kind: 'article' | 'report', material?: PersonalMaterial) => {
    if (material) return '已保存在本机';
    const entry = entries[dailyLearningMaterialId(kind, today)];
    if (unpaired) return '连接个人空间后，内容会自动同步。';
    if (entry?.phase === 'offline') return '待网络恢复，已保存的内容仍可阅读。';
    if (entry?.message && entry.phase === 'error') return entry.message;
    if (clock < dailyLearningReleaseTime(kind, today)) return kind === 'article' ? '今日原文将在早晨更新。' : '今天的学习回顾将在下午整理。';
    if (entry?.phase === 'loading') return '正在更新内容…';
    return kind === 'article' ? '今日原文尚未收到，联网时会自动检查。' : '等待学习记录整理，准备好后会自动收到。';
  };
  const oldId = notice && dailyLearningMaterialId(notice.kind, notice.date);
  const retry = (kind: DailyLearningKind) => void open(kind, today);

  return <section className="fv-daily-learning" aria-label="每日学习" data-daily-date={today}>
    {notice && <div className="fv-daily-learning-notice" role="status">
      <p>{notice.date < today ? `这是一条 ${notice.date} 的旧提醒，下面显示今天的安排。` : `这条提醒的日期是 ${notice.date}，尚未到日期。下面显示今天的安排。`}</p>
      <div>{notice.date < today && <button type="button" disabled={openingId === oldId} onClick={() => void open(notice.kind, notice.date, true)}>查看 {notice.date} 的{notice.kind === 'article' ? '原文' : '日报'}</button>}<button type="button" onClick={() => { setNotice(null); retry(notice.kind); }}>查看今天</button><button type="button" aria-label="关闭旧提醒提示" onClick={() => setNotice(null)}>关闭</button></div>
      {oldId && entries[oldId] && !local(oldId) && <p>{entries[oldId].message || '这份历史材料尚未收到。'}</p>}
    </div>}
    <article className="fv-daily-learning-card" data-daily-kind="article">
      <div className="fv-daily-learning-copy">
        <div className="fv-daily-learning-kicker"><span>今日原文</span><time dateTime={today}>{Number(today.slice(5, 7))} 月 {Number(today.slice(8))} 日</time></div>
        <h2>{article?.title || '每日晨读'}</h2>
        <p className={`fv-daily-learning-state ${article ? 'is-delivered' : ''}`} role="status">{statusText('article', article)}</p>
        {article ? <button className="fv-daily-learning-primary" type="button" onClick={() => retry('article')}>开始阅读<ArrowUpRight size={19}/></button>
          : unpaired ? <button className="fv-daily-learning-primary" type="button" onClick={props.onSettings}>连接个人空间<ArrowUpRight size={19}/></button>
          : articleState?.phase === 'error' ? <button className="fv-daily-learning-primary" type="button" disabled={openingId === articleId} onClick={() => retry('article')}>重试打开<ArrowUpRight size={19}/></button>
          : <p className="fv-daily-learning-hint">也可以接着读下面已保存的内容。</p>}
      </div>
      <div className="fv-daily-learning-art" aria-hidden="true"><img src="/icons/reading-cover.webp" alt="" width="640" height="640"/></div>
    </article>
    {(!unpaired || report || plan) && <div className="fv-daily-learning-secondary">
      {(!unpaired || report) && <article className="fv-daily-learning-report" data-daily-kind="report">
        <FileText size={21}/><div><strong>今日学习回顾</strong><p className="fv-daily-learning-state" role="status">{statusText('report', report)}</p></div>
        {report ? <button type="button" onClick={() => retry('report')} aria-label="打开日报">查看<ArrowUpRight size={16}/></button>
          : reportState?.phase === 'error' ? <button type="button" onClick={() => retry('report')}>重试</button> : null}
      </article>}
      {(!unpaired || plan) && <div className="fv-daily-learning-plan">
        <CalendarDays size={21}/><div><strong>下一步练什么</strong><span>{plan ? plan.title : '学习计划与下次练习目标'}</span></div>
        <button type="button" disabled={!plan && planState?.phase === 'loading'} onClick={() => unpaired && !plan ? props.onSettings() : retry('plan')}>{plan ? '查看计划' : unpaired ? '去连接' : '查看计划'}<ArrowUpRight size={16}/></button>
      </div>}
    </div>}
    {!unpaired && planState?.phase === 'waiting' && !plan && <p className="fv-daily-learning-hint" role="status">学习计划尚未收到。</p>}
    {(openingId || openingMessage) && <div className="fv-daily-learning-opening" role="status">{openingId ? '正在载入指定材料，保存后打开。' : openingMessage}{openingId && <button type="button" onClick={cancelOpening}>取消打开</button>}</div>}
  </section>;
}
