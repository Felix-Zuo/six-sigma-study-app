import { useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { PersonalMaterial } from '../lib/personalLibrary';
import { readingBodyWords } from '../lib/personalReading';
import './StudyEdition.css';

const issueCovers = ['fold', 'flight', 'tide', 'cloth'];
const dateFormat = new Intl.DateTimeFormat('zh-CN', { timeZone: 'UTC', month: 'long', day: 'numeric' });

function issueInformation(article: PersonalMaterial) {
  const words = readingBodyWords(article.textEn, true);
  const count = article.terms.length;
  return [
    words > 0 ? `${words} 词` : '',
    count > 0 ? `${count} 个表达` : '',
    '已保存在本机'
  ].filter(Boolean).join(' · ');
}

type Props = {
  today: string;
  article?: PersonalMaterial;
  pastIssues: PersonalMaterial[];
  status: string;
  canRetry: boolean;
  unpaired: boolean;
  openingId: string;
  onConnect: () => void;
  onOpen: (date: string) => void;
};

export function ReadingIssue({ today, article, pastIssues, status, canRetry, unpaired, openingId, onConnect, onOpen }: Props) {
  const [selected, setSelected] = useState(today);
  const dates = [today, ...pastIssues.map(item => item.id.slice('daily-reading-'.length))];
  const index = Math.max(0, dates.indexOf(selected));
  const date = dates[index];
  const issue = index ? pastIssues[index - 1] : article;
  const timestamp = Date.parse(date + 'T00:00:00Z');
  const cover = issueCovers[Math.floor(timestamp / 86_400_000) % issueCovers.length] || 'flight';
  const label = index === 0 ? '今日原文' : '往期晨读';
  const buttonLabel = issue ? '开始阅读' : unpaired ? '连接个人空间' : canRetry ? '重试打开' : '';
  const start = useRef<{ x: number; y: number } | null>(null);
  const gestureMoved = useRef(false);
  const step = (change: number) => setSelected(dates[Math.max(0, Math.min(index + change, dates.length - 1))]);
  const busy = openingId === (issue?.id || 'daily-reading-' + date);

  return <article className="issue" data-daily-kind="article">
    <div className={`issue-cover issue-${cover}${issue ? '' : ' issue-pending'}`}
      onTouchStart={event => {
        gestureMoved.current = false;
        start.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
      }}
      onTouchCancel={() => { start.current = null; }}
      onTouchEnd={event => {
        const from = start.current; start.current = null;
        if (!from || dates.length < 2) return;
        const delta = event.changedTouches[0].clientX - from.x;
        if (Math.abs(delta) > 44 && Math.abs(delta) > Math.abs(event.changedTouches[0].clientY - from.y) * 1.5) {
          gestureMoved.current = true; step(delta < 0 ? 1 : -1);
        }
      }}>
      <div className="issue-frontis">
        <div className="issue-dateline"><span>{label}</span>
          <time dateTime={date} aria-label={dateFormat.format(timestamp)}>
            <b aria-hidden="true">{date.slice(8)}</b><small aria-hidden="true">{Number(date.slice(5, 7))} 月</small>
          </time>
        </div>
        <img key={cover} className="issue-art" src={`/covers/${cover}.webp`} width="627" height="627" alt="" draggable={false}/>
      </div>
      <div className="issue-type" key={date} aria-live="polite">
        <h2>{issue?.title || '每日晨读'}</h2>
        <div className="issue-colophon"><p className="issue-meta" role="status">{issue ? issueInformation(issue) : status}</p>
        {buttonLabel && <button className="fv-daily-learning-primary issue-read" type="button" disabled={busy}
          onPointerDown={() => { gestureMoved.current = false; }}
          onClick={event => {
            if (event.detail > 0 && gestureMoved.current) { gestureMoved.current = false; return; }
            if (issue || !unpaired) onOpen(date); else onConnect();
          }}>
          {busy ? '正在打开' : buttonLabel}<ArrowRight size={17} aria-hidden="true"/>
        </button>}</div>
      </div>
    </div>
    {dates.length > 1 && <nav className="issue-archive" aria-label="晨读往期">
      <span>翻阅晨读</span>
      <div className="issue-dots" aria-hidden="true">{dates.map((value, i) => <i key={value} className={i === index ? 'is-current' : ''}/>)}</div>
      <button type="button" aria-label="更新一期" disabled={index === 0} onClick={() => step(-1)}><ChevronLeft size={17}/></button>
      <button type="button" aria-label="更早一期" disabled={index === dates.length - 1} onClick={() => step(1)}><ChevronRight size={17}/></button>
    </nav>}
  </article>;
}
