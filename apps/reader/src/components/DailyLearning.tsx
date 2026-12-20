import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, FileText } from 'lucide-react';
import { dailyLearningDate, dailyLearningMaterialId, type DailyLearningKind } from '../lib/dailyLearningSync';
import { listPersonalMaterials, type PersonalMaterial } from '../lib/personalLibrary';
import { mergeNativeBackgroundInbox } from '../lib/backgroundSyncBridge';
import { fetchPersonalMaterialById, subscribePersonalSyncStatus } from '../lib/personalSync';
import './DailyLearning.css';
import { ReadingIssue } from './ReadingIssue';

export { dailyLearningDate, dailyLearningMaterialId } from '../lib/dailyLearningSync';
type DatedRequest = { kind: 'article' | 'report'; date: string; requestId: number };
export type DailyLearningRequest = DatedRequest | { kind: 'material'; id: string; requestId: number };
export const dailyLearningCancelOpenEvent = 'fly-view-cancel-daily-open';
type Opening = { id: string; cancelled: boolean };
type Props = {
  children: React.ReactNode;
  materials: PersonalMaterial[];
  request: DailyLearningRequest | null;
  onRequestHandled: (requestId: number) => void;
  onOpen: (material: PersonalMaterial) => void;
  onSettings: () => void;
};

export function DailyLearning(props: Props) {
  const [clock, setClock] = useState(() => Date.now());
  const [unpaired, setUnpaired] = useState(false);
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
      const material = stored ?? await fetchPersonalMaterialById(id);
      if (action.cancelled) return;
      if (date && kind !== 'plan' && !historical && date !== dailyLearningDate()) {
        setOpeningMessage('日期已更新，下面已切换为今天的学习材料。'); setClock(Date.now()); return;
      }
      if (material && material.id === id && !material.deletedAt) callbacks.current.onOpen(material);
      else setOpeningMessage('未找到这份材料，请在材料库查看其他内容。');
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
    const unsubscribe = subscribePersonalSyncStatus(status => setUnpaired(status.phase === "not-connected"));
    window.addEventListener('online', tick); window.addEventListener('focus', tick);
    window.addEventListener(dailyLearningCancelOpenEvent, back); window.addEventListener('popstate', back);
    document.addEventListener('visibilitychange', visible);
    return () => {
      if (opening.current) opening.current.cancelled = true;
      opening.current = null; unsubscribe();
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
  const article = local(articleId);
  const pastIssues = useMemo(() => props.materials
    .filter(material => !material.deletedAt && /^daily-reading-\d{4}-\d{2}-\d{2}$/.test(material.id) && material.id < articleId)
    .sort((a, b) => b.id.localeCompare(a.id))
    .slice(0, 7), [props.materials, articleId]);
  const report = useMemo(() => props.materials
    .filter(item => !item.deletedAt && /^daily-report-\d{4}-\d{2}-\d{2}$/.test(item.id) && item.id <= dailyLearningMaterialId('report', today))
    .sort((a, b) => b.id.localeCompare(a.id))[0], [props.materials, today]);
  const plan = local('fly-learning-plan-v1');
  const oldId = notice && dailyLearningMaterialId(notice.kind, notice.date);

  return <section className="fv-daily-learning" aria-label="每日学习" data-daily-date={today}>
    {notice && <div className="fv-daily-learning-notice" role="status">
      <p>{notice.date < today ? `这是一条 ${notice.date} 的旧提醒，` : `这条提醒的日期是 ${notice.date}，尚未到日期。`}</p>
      <div>{notice.date < today && <button type="button" disabled={openingId === oldId} onClick={() => void open(notice.kind, notice.date, true)}>查看 {notice.date} 的{notice.kind === 'article' ? '原文' : '日报'}</button>}<button type="button" aria-label="关闭旧提醒提示" onClick={() => setNotice(null)}>关闭</button></div>
    </div>}
    {(article || pastIssues.length > 0) && <ReadingIssue key={today} today={today} article={article} pastIssues={pastIssues}
      openingId={openingId} onOpen={date => void open('article', date, date !== today)}/>}
    {unpaired && !article && !pastIssues.length && <div className="fv-daily-learning-notice">
      <p>连接个人空间后，可以同步已有材料。</p><button type="button" onClick={props.onSettings}>连接个人空间</button>
    </div>}
    {(openingId || openingMessage) && <div className="fv-daily-learning-opening" role="status">{openingId ? '正在载入指定材料，保存后打开。' : openingMessage}{openingId && <button type="button" onClick={cancelOpening}>取消打开</button>}</div>}
    {props.children}
    {(report || plan) && <div className="fv-daily-learning-secondary">
      {report && <article className="fv-daily-learning-report" data-daily-kind="report">
        <FileText size={21}/><div><strong>学习回顾</strong><p className="fv-daily-learning-state">{report.id.slice(-10)}</p></div>
        <button type="button" disabled={openingId === report.id} onClick={() => void openId(report.id)} aria-label="打开日报">查看<ArrowUpRight size={16}/></button>
      </article>}
      {plan && <div className="fv-daily-learning-plan">
        <CalendarDays size={21}/><div><strong>下一步练什么</strong><span>{plan.title}</span></div>
        <button type="button" disabled={openingId === plan.id} onClick={() => void openId(plan.id)}>查看计划<ArrowUpRight size={16}/></button>
      </div>}
    </div>}
  </section>;
}
