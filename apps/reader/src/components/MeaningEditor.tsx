import { useState } from "react";

export function MeaningEditor({ value, suggestion, label, onSave }: {
  value: string; suggestion?: string; label: string; onSave: (value: string) => boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  if (!editing) return <button type="button" className="meaning-edit-link" onClick={() => {
    setDraft(value || suggestion || ""); setEditing(true);
  }}>{value ? "编辑我的修订" : label}</button>;
  return <form className="meaning-editor" onSubmit={event => {
    event.preventDefault();
    if (draft.trim() && onSave(draft.trim())) setEditing(false);
  }}>
    <label>我的修订<textarea value={draft} autoFocus maxLength={4000} onChange={event => setDraft(event.target.value)}/></label>
    <div><button type="submit" disabled={!draft.trim()}>保存修订</button>
      <button type="button" onClick={() => setEditing(false)}>取消</button>
      {value && <button type="button" onClick={() => { if (onSave("")) setEditing(false); }}>恢复原释义</button>}</div>
  </form>;
}
