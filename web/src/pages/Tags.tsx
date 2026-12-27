import { useState } from 'react';
import { Link } from 'react-router';
import { api, type Note, type Tags } from '../api.ts';
import { ErrorText, Icon, useAction } from '../ui.tsx';
import { locale, tr } from '../i18n.ts';

/** 時間標籤的顯示文字；格式與後端的 when 相同 */
export function whenLabel(when: string) {
  if (when === 'today') return tr('今天');
  if (when === 'yesterday') return tr('昨天');
  if (when === 'week') return tr('近 7 天');
  const [y, m, d] = when.split('-').map(Number);
  if (!y || !m) return when;
  return new Date(y, m - 1, d || 1).toLocaleDateString(locale, d ? { year: 'numeric', month: 'numeric', day: 'numeric' } : { year: 'numeric', month: 'long' });
}

/** 筆記上的標籤：加入日期（自動）與自己建立的；點標籤會到筆記本看同一組 */
export function NoteTags({ note, onChange }: { note: Note; onChange: () => unknown }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [known, setKnown] = useState<string[]>([]);
  const { busy, error, run } = useAction();
  const day = new Date(note.created_at).toLocaleDateString('sv-SE');
  const tags = note.tags ?? [];
  const save = (next: string[]) => api(`/notes/${note.id}`, 'PUT', { tags: next }).then(onChange);
  const open = () => { setAdding(true); api<Tags>('/tags').then((t) => setKnown(t.tags.map((x) => x.name)), () => {}); };
  return (
    <div className="stack">
      <div className="note-tags">
        <span className="tag"><Link to={`/notes?when=${day}`}>{whenLabel(day)}</Link></span>
        {tags.map((t) => <span key={t} className="tag brand"><Link to={`/notes?tag=${encodeURIComponent(t)}`}>#{t}</Link><button type="button" disabled={busy} aria-label={tr('移除標籤「{0}」', t)} onClick={() => run(() => save(tags.filter((x) => x !== t)))}><Icon name="close" size={14} /></button></span>)}
        {adding
          ? <form onSubmit={(e) => { e.preventDefault(); const next = text.split(/[,，、]/).filter((t) => t.trim()); if (next.length) run(async () => { await save([...tags, ...next]); setText(''); }); else setAdding(false); }}>
              <input autoFocus list={`tags-${note.id}`} aria-label={tr('新標籤')} placeholder={tr('新標籤')} value={text} maxLength={100} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAdding(false)} />
              <datalist id={`tags-${note.id}`}>{known.filter((k) => !tags.includes(k)).map((k) => <option key={k} value={k} />)}</datalist>
              <button className="btn small" disabled={busy || !text.trim()}>{tr('加入')}</button></form>
          : <button type="button" className="chip small add" onClick={open}>{tr('＋ 標籤')}</button>}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
