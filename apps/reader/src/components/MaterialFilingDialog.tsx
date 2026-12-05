import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowDownToLine, X } from 'lucide-react';
import { classifyMaterial, materialClassificationLabel, materialDirections, materialSections, materialTopics } from '../lib/materialClassification';
import { savePersonalMaterial, type PersonalMaterial } from '../lib/personalLibrary';

export function MaterialFilingDialog({ material, onClose, onSaved }: {
  material: PersonalMaterial;
  onClose: () => void;
  onSaved: (result: PersonalMaterial) => void;
}) {
  const current = classifyMaterial(material);
  const [category, setCategory] = useState(current.direction);
  const [section, setSection] = useState(material.shelf?.section ?? 'auto');
  const [topic, setTopic] = useState(material.shelf?.topic ?? 'auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const topics = category === 'ielts' ? materialTopics[section] : undefined;

  async function move() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await savePersonalMaterial({ ...material, category, shelf: { section, topic } });
      onSaved(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '暂时无法移动，请重试。');
      setBusy(false);
    }
  }

  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fv-dialog-overlay"/>
      <Dialog.Content className="fv-dialog fv-file-dialog" aria-busy={busy}>
        <header><div><Dialog.Title>移动到书架</Dialog.Title><Dialog.Description>{material.title}</Dialog.Description></div>
          <Dialog.Close className="fv-icon" aria-label="关闭整理"><X size={19}/></Dialog.Close>
        </header>
        <form onSubmit={event => { event.preventDefault(); void move(); }}>
          <p className="fv-file-location">当前位置 · {materialClassificationLabel(current)}</p>
          <label>目标书架<select value={category} onChange={event => { setCategory(event.target.value as PersonalMaterial['category']); setSection('auto'); setTopic('auto'); }}>
            {materialDirections.map(option => <option value={option.id} key={option.id}>{option.label}</option>)}
          </select></label>
          <label>栏目<select value={section} onChange={event => { setSection(event.target.value); setTopic('auto'); }}>
            <option value="auto">根据内容自动归类</option>
            {materialSections[category].map(option => <option value={option.id} key={option.id}>{option.label}</option>)}
          </select></label>
          {topics && <label>{section === 'speaking' ? '口语部分' : '阅读题型'}<select value={topic} onChange={event => setTopic(event.target.value)}>
            <option value="auto">根据内容自动归类</option>
            {topics.map(option => <option value={option.id} key={option.id}>{option.label}</option>)}
          </select></label>}
          {error && <p className="fv-error" role="alert">{error}</p>}
          <button className="fv-primary" type="submit" disabled={busy}><ArrowDownToLine size={17}/>{busy ? '正在移动…' : '保存位置'}</button>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
