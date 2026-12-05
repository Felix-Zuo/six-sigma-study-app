import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import './MaterialEditor.css';
import { ArrowRight, Check, FileText, X } from 'lucide-react';
import { classifyMaterial } from '../lib/materialClassification';
import { savePersonalMaterial, type PersonalMaterial } from '../lib/personalLibrary';

export const categoryLabels = { ielts: '雅思英语', interview: '求职面试', work: '职场沟通', general: '日常学习' };
type Category = PersonalMaterial['category'];
type Kind = PersonalMaterial['kind'];
type Props = {
  material?: PersonalMaterial;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (material: PersonalMaterial, read: boolean) => void;
  offerReading?: boolean;
};
const textLimit = 100_000;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '暂时无法保存，请重试。';

export function MaterialEditor({ material, open, onOpenChange, onSaved, offerReading }: Props) {
  const initialCategory = material ? classifyMaterial(material).direction : 'general';
  const [title, setTitle] = useState('');
  const [textEn, setEn] = useState('');
  const [textZh, setZh] = useState('');
  const [category, setCategory] = useState<Category>('general');
  const [kind, setKind] = useState<Kind>('article');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const readingFile = useRef(false);
  const englishFile = useRef<HTMLInputElement>(null);
  const chineseFile = useRef<HTMLInputElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const firstOpenControl = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(material?.title ?? ''); setEn(material?.textEn ?? ''); setZh(material?.textZh ?? '');
    setCategory(initialCategory); setKind(material?.kind ?? 'article');
    setError(''); setNotice('');
  }, [open, material, initialCategory]);

  function close(next: boolean) {
    if (busy) return;
    const changed = title !== (material?.title ?? '') || textEn !== (material?.textEn ?? '') ||
      textZh !== (material?.textZh ?? '') || category !== initialCategory || kind !== (material?.kind ?? 'article');
    if (!next && changed && !window.confirm('内容尚未保存，放弃这次编辑？')) return;
    onOpenChange(next);
  }

  async function importFile(file: File | undefined, language: 'en' | 'zh') {
    if (!file || readingFile.current) return;
    readingFile.current = true;
    setBusy(true); setError(''); setNotice('');
    try {
      if (!/\.(txt|md|markdown)$/i.test(file.name)) throw new Error('请选择 UTF-8 编码的 TXT 或 Markdown 文本。');
      if (file.size > textLimit * 4 + 3) throw new Error('每份原文或译文最多 10 万字，请按章节分开导入。');
      let content: string;
      try { content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).replace(/\r\n?/g, '\n').trim(); }
      catch { throw new Error('文件无法作为 UTF-8 文本读取。你可以直接粘贴正文。'); }
      if (!content || content.includes('\0')) throw new Error('文件中没有可读取的正文。');
      if (content.length > textLimit) throw new Error('每份原文或译文最多 10 万字，请按章节分开导入。');
      const existing = language === 'en' ? textEn : textZh;
      if (existing.trim() && existing !== content && !window.confirm('用所选文件替换这个输入框里的内容？')) return;
      if (language === 'en') setEn(content); else setZh(content);
      if (!title.trim()) setTitle((content.match(/^#\s+([^\n]+)/)?.[1] || file.name.replace(/\.[^.]+$/, '')).slice(0, 180));
      setNotice(language === 'en' ? '已读入原文，可以校对或添加译文。' : '已读入整篇译文。');
    } catch (issue) { setError(errorMessage(issue)); }
    finally { readingFile.current = false; setBusy(false); }
  }

  async function save(read: boolean) {
    if (busy) return;
    if (!title.trim() || (!textEn.trim() && !textZh.trim())) {
      setError('请填写标题和至少一段正文。');
      if (!title.trim()) titleField.current?.focus();
      return;
    }
    setBusy(true); setError('');
    try {
      const now = new Date().toISOString();
      const result = await savePersonalMaterial({
        ...material, id: material?.id ?? crypto.randomUUID(), title: title.trim(), textEn: textEn.trim(), textZh: textZh.trim(),
        category: category === initialCategory && material ? material.category : category, kind,
        ...(category !== initialCategory ? { shelf: { section: 'auto', topic: 'auto' } } : {}),
        terms: material?.terms ?? [], summary: material?.summary ?? '', revision: material?.revision ?? 1,
        source: material?.source ?? 'desktop', createdAt: material?.createdAt ?? now, updatedAt: now
      });
      onOpenChange(false);
      onSaved(result, read);
    } catch (issue) { setError(errorMessage(issue)); }
    finally { setBusy(false); }
  }

  return <Dialog.Root open={open} onOpenChange={close}><Dialog.Portal>
    <Dialog.Overlay className="fv-dialog-overlay"/>
    <Dialog.Content className="fv-dialog material-editor"
      onOpenAutoFocus={event => {
        event.preventDefault();
        firstOpenControl.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        titleField.current?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (firstOpenControl.current?.isConnected) firstOpenControl.current.focus({ preventScroll: true });
      }}>
      <header><div><Dialog.Title>{material ? '编辑学习材料' : '导入阅读材料'}</Dialog.Title>
        <Dialog.Description>粘贴正文或打开 TXT、Markdown 文件。</Dialog.Description></div>
        <Dialog.Close type="button" disabled={busy} aria-label="关闭编辑" className="fv-icon"><X/></Dialog.Close>
      </header>
      <div className="fv-editor-scroll">
        <label>标题<input ref={titleField} value={title} onChange={event => setTitle(event.target.value)} maxLength={180}/></label>
        <div className="material-editor-field"><div><label htmlFor="material-source-en">英文原文</label>
          <button type="button" disabled={busy} onClick={() => englishFile.current?.click()}><FileText size={15}/>打开原文文件</button></div>
          <textarea id="material-source-en" rows={6} value={textEn} onChange={event => setEn(event.target.value)} maxLength={textLimit}/>
          <input type="file" hidden ref={englishFile} aria-label="原文文件" accept=".txt,.md,.markdown" onChange={event => {
            void importFile(event.target.files?.[0], 'en'); event.target.value = '';
          }}/>
        </div>
        <div className="material-editor-field"><div><label htmlFor="material-source-zh">整篇中文译文（选填）</label>
          <button type="button" disabled={busy} onClick={() => chineseFile.current?.click()}><FileText size={15}/>打开译文文件</button></div>
          <textarea id="material-source-zh" rows={3} value={textZh} onChange={event => setZh(event.target.value)} maxLength={textLimit}/>
          <input type="file" hidden ref={chineseFile} aria-label="译文文件" accept=".txt,.md,.markdown" onChange={event => {
            void importFile(event.target.files?.[0], 'zh'); event.target.value = '';
          }}/>
        </div>
        <div className="fv-form-row"><label>书架<select value={category} onChange={event => setCategory(event.target.value as Category)}>
          {Object.entries(categoryLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>形式<select value={kind} onChange={event => setKind(event.target.value as Kind)}>
            <option value="article">阅读文章</option><option value="expression">单词 / 表达</option><option value="memo">备忘录</option></select></label>
        </div>
      </div>
      {error && <p className="fv-error" role="alert">{error}</p>}
      {notice && !error && <p className="fv-status" role="status">{notice}</p>}
      <footer><button type="button" disabled={busy} className={offerReading ? 'material-save-only' : 'fv-primary'} onClick={() => void save(false)}>
        {busy ? '处理中…' : material && offerReading ? '保存修改' : '保存到学习材料'}<Check size={16}/></button>
        {offerReading && <button className="fv-primary" type="button" disabled={busy} onClick={() => void save(true)}>保存并阅读<ArrowRight size={17}/></button>}
      </footer>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
