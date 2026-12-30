import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { langName, PROVIDERS, api, type Example, type Field, type Note, type ProviderId } from '../api.ts';
import { CopyButton, ErrorText, Icon, Page, RefreshButton, SpeakButton, Switch, dueLabel, useAction, useLoad, useShared } from '../ui.tsx';
import { locale, tr } from '../i18n.ts';
import { Words } from '../words.tsx';
import { textLines } from '../lines.ts';
import { NoteTags } from './Tags.tsx';
import { removeNote, useTrash } from '../trash.tsx';

function Value({ field, value, lang }: { field: Field; value: any; lang: string }) {
  if (field.type === 'examples') return <>{(value as Example[]).map((e, i) => <div key={i} className="example"><p><Words text={e.text} lang={lang} />{e.translation && <><br /><span className="muted">{e.translation}</span></>}</p><span className="tools"><SpeakButton small text={e.text} lang={lang} /><CopyButton text={e.text} /></span></div>)}</>;
  if (field.type === 'tags') return <div className="chips">{(value as string[]).map((t) => <span className="tag with-copy" key={t}>{t}<CopyButton tiny text={t.replace(/^[≈≠=]\s*/, "")} /></span>)}</div>;
  if (field.type === 'list') return <ul>{(value as string[]).map((t, i) => <li key={i}>{t} <CopyButton tiny text={t.replace(/^[≈≠=]\s*/, "")} /></li>)}</ul>;
  if (field.type === 'longtext' && field.ai) return <div className="lines">{textLines(String(value)).map((t, i) => <p key={i}><Words mixed text={t} lang={lang} /></p>)}</div>;
  if (field.type === 'image') return <img src={value} alt={field.name} loading="lazy" referrerPolicy="no-referrer" />;
  return <p>{value}</p>;
}

/** auto：剛新增的筆記，打開後自動請 AI 補上空白欄位 */
export function NoteView({ note: saved, onChange, auto }: { note: Note; onChange: () => unknown; auto?: boolean }) {
  const [partial, setPartial] = useState<Record<string, any>>();
  const [switching, setSwitching] = useState<string>();
  const note = { ...saved, language: switching ?? saved.language, data: { ...saved.data, ...partial } };
  const { settings, templates } = useShared();
  const t = templates.find((x) => x.id === note.template_id);
  const ready = settings.providers.filter((p) => p.configured), admin = settings.user.role === 'admin';
  const preferred = settings.ai.tasks.explain ?? settings.ai.default;
  const [provider, setProvider] = useState<ProviderId>(ready.some((p) => p.id === preferred) ? preferred : ready[0]?.id ?? preferred);
  const { busy, error, run } = useAction();
  const generate = (keep: boolean, language?: string) => run(async () => {
    setSwitching(language);
    const own = keep ? Object.fromEntries(Object.entries(saved.data).filter(([, v]) => (Array.isArray(v) ? v.length : v))) : {};
    try { await api(`/notes/${saved.id}/regenerate`, 'POST', { provider: keep || language ? undefined : provider, keep, language }, (p) => setPartial({ ...p, ...own })); await onChange(); } finally { setPartial(undefined); setSwitching(undefined); }
  });
  const started = useRef(false);
  useEffect(() => { if (auto && !started.current && !saved.ai_provider) { started.current = true; generate(true); } }, []);
  const canExplain = ready.length > 0 && t?.fields.some((f) => f.ai);
  const added = new Date(note.created_at).toLocaleDateString(locale);
  const filled = t?.fields.filter((f) => !f.title && f.key !== 'phonetic' && f.key !== 'pos' && (Array.isArray(note.data[f.key]) ? note.data[f.key].length : note.data[f.key])) ?? [];
  return (
    <div className="stack lg">
      <div className="row between">
        <div className="stack"><h2 className="note-title" lang={note.language}>{t?.kind === 'sentence' ? <Words text={note.title} lang={note.language} /> : note.title}</h2><small>{[note.data.phonetic, note.data.pos, !canExplain && langName(note.language), t && tr(t.name)].filter(Boolean).join(' · ')}</small>
          {canExplain && <select className="lang-pick" aria-label={tr('語言')} disabled={busy} value={note.language} onChange={(e) => { const l = e.target.value; if (confirm(tr('改成「{0}」並重新解釋？AI 填寫的欄位會被覆蓋。', langName(l)))) generate(false, l); }}>{[...new Set([...settings.general.languages, note.language])].map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select>}</div>
        <span className="tools"><SpeakButton text={note.title} lang={note.language} /><CopyButton text={note.title} /></span>
      </div>
      {canExplain && (
        <div className="ai-bar"><b role="status">{busy ? tr('AI 解釋中…') : note.ai_provider ? tr('由 AI 產生') : tr('尚未使用 AI 解釋')}</b>
          <span className="row">{admin && ready.length > 1 && <select aria-label={tr('AI 服務')} value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)}>{ready.map((p) => <option key={p.id} value={p.id}>{PROVIDERS[p.id].name}</option>)}</select>}
            <button className="btn primary small" disabled={busy} title={tr('會覆蓋 AI 欄位的內容')} onClick={() => (!note.ai_provider || confirm(tr('重新產生會覆蓋 AI 填寫的欄位，要繼續嗎？'))) && generate(!note.ai_provider)}>{busy ? tr('產生中…') : note.ai_provider ? tr('重新產生') : tr('產生')}</button></span></div>
      )}
      <ErrorText>{error}</ErrorText>
      <NoteTags note={saved} onChange={onChange} />
      {filled.map((f) => <div key={f.key} className="stack note-field"><span>{tr(f.name)}{f.type === 'examples' && canExplain && !/^zh/i.test(note.language) && <small> · {tr('點單字看翻譯')}</small>}</span><Value field={f} value={note.data[f.key]} lang={note.language} /></div>)}
      {!filled.length && !busy && <p className="muted">{tr('這則筆記還沒有內容，可以按「編輯筆記」自己填。')}</p>}
      <div className="row between wrap"><small>{note.source === 'line' ? tr('{0} 從 LINE 加入', added) : tr('{0} 從網頁加入', added)}{note.mistakes > 0 && tr(' · 答錯 {0} 次', note.mistakes)}</small><small>{tr('下次複習：{0}', dueLabel(note.due_at))}</small></div>
      <div className="actions"><button type="button" className="btn danger fit" onClick={() => removeNote(saved)}><Icon name="trash" size={18} />{tr('刪除')}</button><Link className="btn" to={`/notes/${note.id}/edit`}>{tr('編輯筆記')}</Link><Link className="btn primary" to={`/pronounce?note=${note.id}`}>{tr('練習發音')}</Link></div>
    </div>
  );
}

/** 筆記刪掉後離開它的頁面；上一頁也是同一則時會繼續往回 */
function useLeaveDeleted(id?: string) {
  const { hidden } = useTrash();
  const nav = useNavigate(), { key } = useLocation();
  const gone = !!id && hidden.has(Number(id));
  useEffect(() => { if (gone) window.history.state?.idx > 0 ? nav(-1) : nav('/notes', { replace: true }); }, [gone, key]);
}

/** 從一則筆記直接到另一則時重新開始，新的那則才會自動補上解釋 */
export const NotePage = () => { const { id } = useParams(); return <NoteById key={id} id={id!} />; };
function NoteById({ id }: { id: string }) {
  useLeaveDeleted(id);
  const { state, pathname } = useLocation();
  const nav = useNavigate();
  const { data, error, setData } = useLoad(() => api<Note>(`/notes/${id}`), [id]);
  // 重新整理或返回時不要再自動產生一次
  const [auto] = useState(() => !!state?.explain);
  useEffect(() => { if (state?.explain) nav(pathname, { replace: true }); }, []);
  return <Page title={tr('單字筆記')} back="/notes" narrow right={<RefreshButton />}><ErrorText>{error}</ErrorText>{data && String(data.id) === id && <section className="card"><NoteView key={id} note={data} auto={auto} onChange={async () => setData(await api(`/notes/${id}`))} /></section>}</Page>;
}

function Input({ field, value, onChange }: { field: Field; value: any; onChange: (v: any) => void }) {
  if (field.type === 'examples') {
    const list: Example[] = value ?? [];
    const set = (i: number, p: Partial<Example>) => onChange(list.map((e, j) => (j === i ? { ...e, ...p } : e)));
    return <div className="stack lg">{list.map((e, i) => (
      <div key={i} className="row"><div className="stack grow"><input aria-label={tr('例句 {0}', i + 1)} placeholder={tr('原文')} value={e.text} onChange={(x) => set(i, { text: x.target.value })} /><input aria-label={tr('例句 {0} 翻譯', i + 1)} placeholder={tr('翻譯')} value={e.translation} onChange={(x) => set(i, { translation: x.target.value })} /></div>
        <button type="button" className="icon-btn" aria-label={tr('刪除例句 {0}', i + 1)} onClick={() => onChange(list.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button></div>))}
      <button type="button" className="btn small" onClick={() => onChange([...list, { text: '', translation: '' }])}>{tr('＋ 新增例句')}</button></div>;
  }
  if (field.type === 'tags' || field.type === 'list') {
    const text = Array.isArray(value) ? value.join('\n') : value ?? '';
    return <textarea rows={3} placeholder={tr('一行一個')} value={text} onChange={(e) => onChange(e.target.value.split('\n'))} />;
  }
  if (field.type === 'longtext') return <textarea rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  return <input type={field.type === 'image' ? 'url' : 'text'} placeholder={field.type === 'image' ? tr('https:// 圖片網址') : undefined} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
}

export function NoteEdit() {
  const { id } = useParams();
  useLeaveDeleted(id);
  const { data, error } = useLoad(() => (id ? api<Note>(`/notes/${id}`) : Promise.resolve(null)), [id]);
  if (data === undefined) return <Page title={tr('編輯筆記')} back="/notes" narrow><ErrorText>{error}</ErrorText></Page>;
  return <EditForm key={data?.id ?? 'new'} note={data} />;
}
function EditForm({ note }: { note: Note | null }) {
  const { templates, settings } = useShared();
  const nav = useNavigate();
  const [tid, setTid] = useState(note?.template_id ?? (templates.find((t) => t.kind === 'word' && t.language?.split('-')[0] === settings.general.language.split('-')[0]) ?? templates.find((t) => t.kind === 'word' && !t.language) ?? templates[0]).id);
  const [title, setTitle] = useState(note?.title ?? '');
  const [data, setData] = useState<Record<string, any>>(note?.data ?? {});
  const explain = settings.providers.find((p) => p.id === (settings.ai.tasks.explain ?? settings.ai.default))!;
  const [ai, setAi] = useState(!note && explain.configured);
  const { busy, error, run } = useAction();
  const t = templates.find((x) => x.id === tid)!;
  const langs = settings.general.languages;
  const [picked, setPicked] = useState(note?.language);
  const language = picked ?? t.language ?? settings.general.language;
  const save = () => run(async () => {
    const n = note ? await api<Note>(`/notes/${note.id}`, 'PUT', { title, data, language }) : await api<Note>('/notes', 'POST', { template_id: tid, language, title, data });
    nav(`/notes/${n.id}`, { replace: true, state: { explain: !note && ai } });
  });
  return (
    <Page title={note ? tr('編輯筆記') : tr('新增筆記')} back="/notes" narrow right={note && <button className="btn danger small" onClick={() => removeNote(note)}>{tr('刪除')}</button>}>
      <form className="card stack lg" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {!note && <div className="chips" role="group" aria-label={tr('範本')}>{templates.map((x) => <button type="button" key={x.id} className="chip" aria-pressed={x.id === tid} onClick={() => setTid(x.id)}>{tr(x.name)}</button>)}</div>}
        <label className="field">{tr(t.fields.find((f) => f.title)!.name)}<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={500} autoFocus={!note} /></label>
        <label className="field">{tr('語言')}<select value={language} onChange={(e) => setPicked(e.target.value)}>{[...new Set([...langs, language])].map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select></label>
        {!note && explain.configured && <div className="row between"><div className="stack"><b>{tr('由 AI 填寫其餘欄位')}</b><small>{tr('你自己填的內容會保留')}</small></div><Switch on={ai} label={tr('由 AI 填寫')} onChange={setAi} /></div>}
        {t.fields.filter((f) => !f.title).map((f) => {
          const input = <Input field={f} value={data[f.key]} onChange={(v) => setData((d) => ({ ...d, [f.key]: v }))} />;
          return f.type === 'examples' ? <div key={f.key} className="field" role="group" aria-label={tr(f.name)}>{tr(f.name)}{input}</div> : <label key={f.key} className="field">{tr(f.name)}{input}</label>;
        })}
        <ErrorText>{error}</ErrorText>
        <button className="btn primary" disabled={busy || !title.trim()}>{busy ? tr('儲存中…') : tr('儲存')}</button>
      </form>
    </Page>
  );
}
