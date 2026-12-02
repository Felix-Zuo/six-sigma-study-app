import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useReducedMotion } from 'motion/react';
import { ArrowUpRight, ArrowRight, BookOpen, Check, Cloud, Edit3, FileText, Headphones, MessageCircle, Plus, Search, Send, Sparkles, Trash2, X, Brain, Bookmark, RotateCw } from 'lucide-react';
import { deleteLearningMemory, deletePersonalMaterial, listLearningMemories, saveLearningMemory, savePersonalMaterial, type PersonalMaterial, type LearningMemory } from '../lib/personalLibrary';
import type { useStudyConversation } from './useStudyConversation';
import { classifyMaterial, materialClassificationLabel, materialDirections, materialMatchesFilter, materialMatchesSearch, materialSearchText, materialSections, materialTopics, type MaterialFilter } from '../lib/materialClassification';
import './PersonalLibraryView.css';
import { MaterialFilingDialog } from './MaterialFilingDialog';
import { Ellipsis, FolderInput, SlidersHorizontal } from 'lucide-react';
import { personalReadingLabel } from '../lib/personalReading';

import type { ReaderPositionMap } from '../lib/readerPositionStore';

const shelfArtwork = Object.fromEntries(['flight','fold','cloth','tide'].map(name => ['--shelf-'+name, 'url("/covers/'+name+'.webp")'])) as React.CSSProperties;
const shelfDate = new Intl.DateTimeFormat('zh-CN', {month: 'short', day: 'numeric'});

export const categoryLabels = { ielts: '雅思英语', interview: '求职面试', work: '职场沟通', general: '日常学习' };
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const errorText = (error: unknown) => error instanceof Error ? error.message : '暂时未完成，请重试。';
type MaterialProps = { materials: PersonalMaterial[]; onOpen: (id: string) => void; onChanged: () => void; onTerms: (material: PersonalMaterial) => void };

export function StudyHome({ due, completed, goal, bookTitle, hasPosition, pageLabel, onContinue, onNavigate }: {
  due: number; completed: number; goal: number; bookTitle: string;
  hasPosition: boolean; pageLabel: string; onContinue: () => void;
  onNavigate: (view: 'library'|'chat'|'vocab'|'notes'|'questions'|'favorites') => void;
}) {
  return <div className="fv-home fv-study-desk edition-desk">
    <section aria-labelledby="desk-reading">
      <h2 id="desk-reading">{hasPosition ? '接着学' : '开始学习'}</h2>
      <button type="button" className="fv-continue desk-row reading-return" onClick={onContinue}>
        <span className="return-cover" aria-hidden="true"/>
        <span><small>{hasPosition ? '继续阅读' : '打开教材'}{pageLabel && ` · ${pageLabel}`}</small><strong>{bookTitle}</strong></span>
        <ArrowRight aria-hidden="true"/>
      </button>
      <button type="button" className="desk-row review-return" onClick={()=>onNavigate('vocab')}>
        <span className="review-dial" aria-hidden="true">
          <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16"/><circle cx="20" cy="20" r="16" pathLength="100"
            strokeDasharray={`${goal ? Math.min(100, completed / goal * 100) : 0} 100`}/></svg><RotateCw size={16}/>
        </span>
        <span><small>今日复习</small><strong>{due ? `${due} 个词与短语待复习` : '查看我的词本'}</strong></span>
        <span className="desk-count" aria-label={`今日完成 ${completed}，目标 ${goal}`}>{completed} / {goal}</span>
      </button>
    </section>
    <section className="desk-tools" aria-label="学习工具">
      <button type="button" onClick={()=>onNavigate('notes')}><FileText/>笔记</button>
      <button type="button" onClick={()=>onNavigate('favorites')}><Bookmark/>收藏</button>
      <button type="button" onClick={()=>onNavigate('questions')}><Brain/>题库训练</button>
    </section>
  </div>;
}

export function MaterialEditor({ material, open, onOpenChange, onSaved }: { material?: PersonalMaterial; open:boolean; onOpenChange:(open:boolean)=>void; onSaved:(m:PersonalMaterial)=>void }) {
  const initialCategory=useMemo(()=>material?classifyMaterial(material).direction:'general',[material]);
  const [title,setTitle]=useState(''); const [textEn,setEn]=useState(''); const [textZh,setZh]=useState('');
  const [category,setCategory]=useState<PersonalMaterial['category']>('general'); const [kind,setKind]=useState<PersonalMaterial['kind']>('article');
  const [error,setError]=useState(''); const [busy,setBusy]=useState(false);
  useEffect(()=>{if(open){setTitle(material?.title??'');setEn(material?.textEn??'');setZh(material?.textZh??'');setCategory(initialCategory);setKind(material?.kind??'article');setError('');}},[open,material,initialCategory]);
  async function save(){setBusy(true);setError('');try{if(!title.trim()||(!textEn.trim()&&!textZh.trim()))throw new Error('请填写标题和至少一段正文。');const result=await savePersonalMaterial({...material,id:material?.id??id(),title:title.trim(),textEn:textEn.trim(),textZh:textZh.trim(),category:category===initialCategory&&material?material.category:category,kind,...(category!==initialCategory ? {shelf:{section:'auto',topic:'auto'}} : {}),terms:material?.terms??[],summary:material?.summary??'',revision:material?.revision??1,source:material?.source??'chat',createdAt:material?.createdAt??now(),updatedAt:now()});onSaved(result);onOpenChange(false);}catch(e){setError(errorText(e));}finally{setBusy(false);}}
  return <Dialog.Root open={open} onOpenChange={v=>{if(busy)return;if(!v && (title!==(material?.title??'')||textEn!==(material?.textEn??'')||textZh!==(material?.textZh??'')||category!==initialCategory||kind!==(material?.kind??'article')) && !window.confirm('这段内容尚未保存，确定关闭？'))return;onOpenChange(v);}}><Dialog.Portal><Dialog.Overlay className="fv-dialog-overlay"/><Dialog.Content className="fv-dialog"><header><div><Dialog.Title>{material?'编辑学习材料':'保存一段好内容'}</Dialog.Title><Dialog.Description>原文、翻译和阅读进度会保留在你的学习空间。</Dialog.Description></div><Dialog.Close aria-label="关闭编辑" className="fv-icon"><X/></Dialog.Close></header><div className="fv-editor-scroll"><label>标题<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={180}/></label><div className="fv-form-row"><label>分类<select value={category} onChange={e=>setCategory(e.target.value as PersonalMaterial['category'])}>{Object.entries(categoryLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>形式<select value={kind} onChange={e=>setKind(e.target.value as PersonalMaterial['kind'])}><option value="article">阅读文章</option><option value="expression">单词 / 表达</option><option value="memo">备忘录</option></select></label></div><label>英文原文<textarea rows={6} value={textEn} onChange={e=>setEn(e.target.value)} maxLength={100000}/></label><label>中文翻译或说明（可稍后补充）<textarea rows={4} value={textZh} onChange={e=>setZh(e.target.value)} maxLength={100000}/></label></div>{error&&<p className="fv-error" role="alert">{error}</p>}<button className="fv-primary" disabled={busy} onClick={()=>void save()}>{busy?'保存中…':'保存到学习材料'}<Check size={18}/></button></Dialog.Content></Dialog.Portal></Dialog.Root>;
}

export type LibraryBrowseState = { scope: 'materials'|'books'; filter: MaterialFilter; query: string; kind: 'all'|'article'|'memo'|'expression'; navigationOpen: boolean };

export function PersonalLibraryView({materials,onOpen,onChanged,onTerms,onCollect,children,positions,browseState,onBrowseStateChange}:MaterialProps&{onCollect?:()=>void;positions?:ReaderPositionMap;children?:React.ReactNode;browseState?:LibraryBrowseState;onBrowseStateChange?:(state:LibraryBrowseState)=>void}){
  const [scope,setScope]=useState<'materials'|'books'>(browseState?.scope??'materials');
  const [filter,setFilter]=useState<MaterialFilter>(browseState?.filter??{direction:'all',section:'all',topic:'all'});
  const [query,setQuery]=useState(browseState?.query??'');
  const [kind,setKind]=useState<LibraryBrowseState['kind']>(browseState?.kind??'all');
  const [navigationOpen,setNavigationOpen]=useState(browseState?.navigationOpen??false);
  const [filing,setFiling]=useState<PersonalMaterial>();
  const [editing,setEditing]=useState<PersonalMaterial>();
  const [editor,setEditor]=useState(false);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{setStatus('');setError('');},[filter,query,scope]);
  useEffect(()=>{onBrowseStateChange?.({scope,filter,query,kind,navigationOpen});},[scope,filter,query,kind,navigationOpen,onBrowseStateChange]);
  const indexed=useMemo(()=>materials.filter(material=>!material.deletedAt).map(material=>{
    const classification=classifyMaterial(material);
    return {material,classification,searchText:materialSearchText(material,classification)};
  }),[materials]);
  const searched=useMemo(()=>indexed.filter(entry=>(kind==='all'||entry.material.kind===kind)&&materialMatchesSearch(entry.searchText,query)),[indexed,query,kind]);
  const visible=searched.filter(entry=>materialMatchesFilter(entry.classification,filter)).sort((a,b)=>b.material.createdAt.localeCompare(a.material.createdAt));
  const direction=materialDirections.find(option=>option.id===filter.direction);
  const sections=filter.direction==='all'?[]:materialSections[filter.direction];
  const topics=filter.direction==='ielts'?(materialTopics[filter.section]??[]):[];
  const section=sections.find(option=>option.id===filter.section);
  const topic=topics.find(option=>option.id===filter.topic);
  const selection=[direction?.label,section?.label,topic?.label].filter(Boolean).join(' / ')||'所有材料';
  const hasFilter=filter.direction!=='all'||query.trim().length>0||kind!=='all';
  const reset=()=>{setFilter({direction:'all',section:'all',topic:'all'});setQuery('');setKind('all');};
  const add=()=>{setEditing(undefined);setEditor(true);};
  const count=(next:MaterialFilter)=>searched.filter(entry=>materialMatchesFilter(entry.classification,next)).length;

  const coverDirections=materialDirections.map(option=>({...option,total:count({direction:option.id,section:'all',topic:'all'})}))
    .sort((a,b)=>Number(b.total>0)-Number(a.total>0));

  return <div className="fv-library fv-library-browser fv-shelves" style={shelfArtwork} data-empty={indexed.length===0}>
    <div className="fv-library-scope" role="group" aria-label="材料与教材">
      <button type="button" aria-pressed={scope==='materials'} onClick={()=>setScope('materials')}><FileText size={17}/><span>学习材料</span><small>{indexed.length}</small></button>
      {children&&<button type="button" aria-pressed={scope==='books'} onClick={()=>setScope('books')}><BookOpen size={17}/><span>系统教材</span><ArrowUpRight size={15}/></button>}
    </div>
    {scope==='books'&&children?<div className="fv-library-books">{children}</div>:<>
      <div className="fv-library-tools">
        <div className="fv-search"><Search size={18} aria-hidden="true"/><input type="search" aria-label="搜索学习材料" placeholder="搜索中英文、原文或词句" value={query} onChange={event=>setQuery(event.target.value)}/>{query&&<button type="button" aria-label="清除搜索" onClick={()=>setQuery('')}><X size={16}/></button>}</div>
        <button type="button" className="fv-icon" aria-label="添加材料" onClick={add}><Plus/></button>
      </div>
      {indexed.length>0 && !navigationOpen && !query.trim() && <div className="fv-shelf-covers" role="group" aria-label="浏览书架">
        {coverDirections.map(option=><button type="button" className={'fv-shelf-cover cover-'+option.id} key={option.id} aria-label={option.label+'，'+option.total+' 项'} onClick={()=>{
          setFilter({direction:option.id,section:'all',topic:'all'});setNavigationOpen(true);
        }}>
          <div className="fv-cover-art" aria-hidden="true"/><span><strong>{option.label}</strong><small>{option.total} 项</small></span>
        </button>)}
      </div>}
      <div className="fv-library-kind" role="group" aria-label="内容形式">
        {([['all','全部'],['article','文章'],['memo','计划与笔记'],['expression','表达']] as const).map(([value,label])=><button type="button" key={value} aria-pressed={kind===value} onClick={()=>setKind(value)}>{label}</button>)}
      </div>
      <details className="fv-library-navigation" aria-label="按学习方向浏览" open={navigationOpen} onToggle={event=>setNavigationOpen(event.currentTarget.open)}>
        <summary><SlidersHorizontal size={15} aria-hidden="true"/><span>{navigationOpen?'收起分类':'细分目录'}</span><small>{filter.direction==='all'?'栏目与题型':selection}</small></summary>
        <div className="fv-library-navigation-heading"><span>学习方向</span><button type="button" aria-pressed={filter.direction==='all'} onClick={()=>setFilter({direction:'all',section:'all',topic:'all'})}>所有材料 <span>{searched.length}</span></button></div>
        <div className="fv-library-directions" data-compact={filter.direction!=='all'} role="group" aria-label="学习方向">
          {materialDirections.map(option=><button type="button" key={option.id} aria-pressed={filter.direction===option.id} onClick={()=>setFilter({direction:option.id,section:'all',topic:'all'})}>
            <span><strong>{option.label}</strong><small>{count({direction:option.id,section:'all',topic:'all'})}</small></span><em>{option.hint}</em>
          </button>)}
        </div>
        {sections.length>0&&<div className="fv-library-facets" role="group" aria-label={`${direction?.label}分类`}>
          <button type="button" aria-pressed={filter.section==='all'} onClick={()=>setFilter(current=>({...current,section:'all',topic:'all'}))}>全部</button>
          {sections.map(option=><button type="button" key={option.id} aria-pressed={filter.section===option.id} onClick={()=>setFilter(current=>({...current,section:option.id,topic:'all'}))}>{option.label}<small>{count({...filter,section:option.id,topic:'all'})}</small></button>)}
        </div>}
        {topics.length>0&&<div className="fv-library-topics" role="group" aria-label={`${section?.label}细分`}>
          <span>{filter.section==='reading'?'阅读题型':'口语部分'}</span>
          <div><button type="button" aria-pressed={filter.topic==='all'} onClick={()=>setFilter(current=>({...current,topic:'all'}))}>全部</button>{topics.map(option=><button type="button" key={option.id} title={option.hint} aria-pressed={filter.topic===option.id} onClick={()=>setFilter(current=>({...current,topic:option.id}))}>{option.label}<small>{count({...filter,topic:option.id})}</small></button>)}</div>
        </div>}
      </details>
      <div className="fv-library-result-heading"><p role="status" aria-live="polite"><strong>{hasFilter?selection:'最近收录'}</strong><span>{query.trim()?`搜索“${query.trim()}” · `:''}{visible.length} 项</span></p>{hasFilter&&<button type="button" onClick={reset}>重置筛选</button>}</div>
      {status&&<p role="status" className="fv-status">{status}</p>}
      {error&&<p role="alert" className="fv-error">{error}</p>}
      {visible.length===0?<div className="fv-empty"><FileText size={32}/>
        <h2>{indexed.length===0?'留下一段想学的内容':query.trim()?'没有找到匹配的材料':'这里还没有材料'}</h2>
        <p>{indexed.length===0?'文章、自我介绍或喜欢的表达，都可以收进来随时阅读。':query.trim()?'试试更短的关键词，或回到所有材料查找。':`之后收录的${section?.label??direction?.label??'学习'}内容会出现在这里。`}</p>
        {indexed.length>0&&hasFilter?<button type="button" className="fv-primary" onClick={reset}>查看所有材料 <ArrowRight size={18}/></button>:<button type="button" className="fv-primary" onClick={add}>收下一段原文 <Plus size={18}/></button>}
        {indexed.length===0&&onCollect&&<button className="fv-empty-chat" type="button" onClick={onCollect}><MessageCircle size={16}/>去聊天收录</button>}
      </div>:<div className="fv-material-list">{visible.map(({material:m,classification})=><article key={m.id} className={`fv-material-card fv-category-${classification.direction}`}>
        <button type="button" className="fv-material-main" data-open-book={`personal-${m.id}`} onClick={()=>onOpen(`personal-${m.id}`)}>
          <div className="fv-material-meta"><span>{materialClassificationLabel(classification)}</span><small>{personalReadingLabel(m.kind)}</small></div>
          <h2>{m.title}</h2><p>{m.summary||m.textEn||m.textZh}</p>
          <footer><span>{positions?.['personal-'+m.id]?.partStart!==undefined&&<b className="fv-read-again">接着读 · </b>}{m.kind==='memo'?'打开查看':`${m.textEn.trim()?`${m.textEn.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)?.length??0} 个英文词`:'中文材料'}${m.terms.length?` · ${m.terms.length} 个表达`:''}`}</span><time dateTime={m.createdAt}>{shelfDate.format(new Date(m.createdAt))}</time></footer>
        </button>
        <details className="fv-material-management" name="material-actions"><summary aria-label={`管理 ${m.title}`}><Ellipsis size={19} aria-hidden="true"/></summary><div className="fv-material-actions">
          <button type="button" onClick={()=>setFiling(m)}><FolderInput size={16}/>移动到书架</button>
          <button type="button" onClick={()=>{setEditing(m);setEditor(true);}} aria-label={`编辑 ${m.title}`}><Edit3 size={16}/>编辑</button>
          {m.terms.length>0&&<button type="button" onClick={()=>{onTerms(m);setStatus('已加入词本，重复词条会自动跳过。');}}><Plus size={16}/>加入词本</button>}
          <button type="button" className="fv-delete" aria-label={`删除 ${m.title}`} onClick={()=>{if(window.confirm(`从材料库移除“${m.title}”？已有学习记录会保留。`)){setError('');void deletePersonalMaterial(m.id,m.revision).then(onChanged).catch(reason=>setError(errorText(reason)));}}}><Trash2 size={16}/></button>
        </div></details>
      </article>)}</div>}
    </>}
    {filing&&<MaterialFilingDialog material={filing} onClose={()=>setFiling(undefined)} onSaved={result=>{
      setFiling(undefined);onChanged();setStatus('已移至 '+materialClassificationLabel(classifyMaterial(result))+'。');
    }}/>}
    <MaterialEditor open={editor} material={editing} onOpenChange={setEditor} onSaved={()=>onChanged()}/>
  </div>;
}

export function StudyChat({ conversation, onChanged, onOpen, onTerms, onSettings }: MaterialProps & {
  conversation: ReturnType<typeof useStudyConversation>;
  onSettings: () => void;
}) {
  const { messages, draft, setDraft, mode, setMode, busy, error, setError, saved, setSaved, suggestions, setSuggestions, send } = conversation;
  const [editor, setEditor] = useState(false);
  const [raw, setRaw] = useState<PersonalMaterial>();
  const [showLatest, setShowLatest] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const following = useRef(true);
  const reduced = useReducedMotion();

  function scrollToLatest(smooth = true) {
    if (!log.current) return;
    following.current = true;
    setShowLatest(false);
    log.current.scrollTo({ top: log.current.scrollHeight, behavior: smooth && !reduced ? 'smooth' : 'instant' });
  }
  useEffect(() => {
    if (following.current) scrollToLatest(false);
    else setShowLatest(true);
  }, [messages, busy, error, saved, suggestions]);

  function saveRaw(content = draft) {
    const text = content.trim();
    if (!text) return;
    setRaw({ id: id(), title: text.split('\n')[0].slice(0, 65), category: 'general', kind: 'article',
      textEn: /[a-z]/i.test(text) ? text : '', textZh: /[a-z]/i.test(text) ? '' : text,
      terms: [], summary: '', createdAt: now(), updatedAt: now(), revision: 1, source: 'chat' });
    setEditor(true);
  }
  function submit() {
    following.current = true;
    void send();
  }
  return <div className="fv-chat">
    <div className="fv-chat-context">
      <strong>学习对话</strong>
      <button type="button" className="fv-chat-settings" aria-label="AI连接设置" onClick={onSettings}>助教设置<ArrowUpRight size={16}/></button>
    </div>
    <div className="fv-chat-messages" ref={log} role="log" aria-label="学习对话" tabIndex={0} onScroll={e => {
      const el = e.currentTarget;
      following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 44;
      if (following.current) setShowLatest(false);
    }}>
      {messages.length === 0 && <div className="fv-chat-welcome">
        <h2>想练哪一句？</h2>
        <p>贴一段喜欢的英文，就能整理成可以点读的材料。</p>
        <div className="fv-prompt-grid">{['帮我练习英文自我介绍', '怎样自然地表达不同意见？', '给我一个雅思口语练习话题'].map(prompt =>
          <button key={prompt} type="button" onClick={() => { setMode('chat'); setDraft(prompt); input.current?.focus(); }}>
            {prompt}<ArrowUpRight size={15}/>
          </button>
        )}</div>
      </div>}
      {messages.map(m => <div key={m.id} className={`fv-message fv-message-${m.role}`}>
        <small>{m.role === 'user' ? '你' : '学习助教'}</small><p>{m.content}</p>
        {m.role === 'assistant' && <button type="button" className="fv-message-save" onClick={() => saveRaw(m.content)}><Plus size={14}/>收录这段表达</button>}
      </div>)}
      {saved && <div className="fv-saved-result" role="status">
        <span><Check size={17}/>已整理到「{categoryLabels[saved.category]}」</span><strong>{saved.title}</strong>
        <div><button onClick={() => onOpen(`personal-${saved.id}`)}>开始阅读<ArrowRight size={16}/></button>
          {saved.terms.length > 0 && <button onClick={() => onTerms(saved)}>收藏 {saved.terms.length} 个表达</button>}</div>
      </div>}
      {suggestions.map(text => <button key={text} className="fv-memory-suggestion" onClick={() =>
        void saveLearningMemory({ id: id(), text, createdAt: now(), source: 'assistant', enabled: true })
          .then(() => setSuggestions(items => items.filter(v => v !== text))).catch(e => setError(errorText(e)))}>
        <Brain size={16}/><span>记住这个偏好：{text}</span><Plus size={16}/>
      </button>)}
      {busy && <p role="status" className="fv-thinking"><span/><span/><span/>{mode === 'collect' ? '正在整理原文与表达…' : '正在回复…'}</p>}
      {error && <div className="fv-error" role="alert"><strong>助教暂时未完成</strong><span>{error}</span>
        <button onClick={onSettings}>检查 AI 设置</button></div>}
    </div>
    {showLatest && <button className="fv-latest-message" onClick={() => scrollToLatest()}>查看最新消息 ↓</button>}
    <div className="fv-composer">
      <div className="fv-compose-modes">
        <button disabled={busy} aria-pressed={mode === 'collect'} onClick={() => setMode('collect')}><FileText size={15}/>整理收录</button>
        <button disabled={busy} aria-pressed={mode === 'chat'} onClick={() => setMode('chat')}><MessageCircle size={15}/>聊天练习</button>
      </div>
      <textarea ref={input} aria-label="发送给学习助教" disabled={busy} value={busy ? '' : draft} maxLength={12000}
        onChange={e => setDraft(e.target.value)} placeholder={busy ? '助教正在处理…' : mode === 'collect' ? '把文章、句子或自我介绍贴在这里…' : '说说你想练习什么…'} rows={2}
        onKeyDown={e => { if (!e.nativeEvent.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }}/>
      <div className="fv-compose-bottom"><button onClick={() => saveRaw()} disabled={!draft.trim() || busy}>直接保存原文</button>
        <button className="fv-send" disabled={!draft.trim() || busy} onClick={submit} aria-label={mode === 'collect' ? '整理并收录' : '发送消息'}>
          <span>{mode === 'collect' ? '整理并收录' : '发送'}</span><Send size={17}/>
        </button>
      </div>
    </div>
    <MaterialEditor material={raw} open={editor} onOpenChange={setEditor} onSaved={m => {
      setSaved(m);
      if (raw && (raw.textEn || raw.textZh) === draft.trim()) setDraft('');
      setError('');
      following.current = true;
      onChanged();
    }}/>
  </div>;
}

export function MemoryManager(){const [memories,setMemories]=useState<LearningMemory[]>([]);const [draft,setDraft]=useState('');const [error,setError]=useState('');const refresh=()=>void listLearningMemories().then(setMemories).catch(e=>setError(errorText(e)));useEffect(refresh,[]);return <section className="fv-settings-card"><div className="fv-section-heading"><h2><Brain size={20}/>学习记忆</h2><span>{memories.length} 条</span></div><p>你的目标、偏好和已确认的信息。可以随时修改或删除。</p><div className="fv-memory-input"><input value={draft} maxLength={600} onChange={e=>setDraft(e.target.value)} aria-label="新增学习记忆" placeholder="例如：先让我完整回答，再集中纠错"/><button className="fv-icon" disabled={!draft.trim()} aria-label="保存学习记忆" onClick={()=>void saveLearningMemory({id:id(),text:draft.trim(),createdAt:now(),source:'user',enabled:true}).then(()=>{setDraft('');refresh();}).catch(e=>setError(errorText(e)))}><Plus/></button></div>{memories.map(m=><div key={m.id} className="fv-memory-row"><input type="checkbox" checked={m.enabled} aria-label={`启用记忆 ${m.text}`} onChange={e=>void saveLearningMemory({...m,enabled:e.target.checked}).then(refresh).catch(e=>setError(errorText(e)))}/><span>{m.text}</span><button className="fv-icon" aria-label={`删除记忆 ${m.text}`} onClick={()=>void deleteLearningMemory(m.id).then(refresh).catch(e=>setError(errorText(e)))}><Trash2 size={16}/></button></div>)}{error&&<p role="alert" className="fv-error">{error}</p>}</section>;}
