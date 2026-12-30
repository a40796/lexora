import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, langName, type Note, type WordHit } from '../api.ts';
import { ErrorText, Icon, Segments, SpeakButton, useAction, useShared } from '../ui.tsx';
import { tr } from '../i18n.ts';
import { NoteView } from './Note.tsx';
import { useTrash } from '../trash.tsx';

type Mode = 'word' | 'meaning';

/** 首頁的查詢框：結果顯示在同一頁，輸入框一直都在，可以接著查下一個 */
export function Lookup({ onSaved }: { onSaved: () => void }) {
  const { settings } = useShared();
  const provider = settings.providers.find((p) => p.id === (settings.ai.tasks.explain ?? settings.ai.default))!;
  const [picked, setMode] = useState<Mode>(() => (localStorage.getItem('lookup-mode') === 'meaning' ? 'meaning' : 'word'));
  // 反查一定要有 AI
  const mode = provider.configured ? picked : 'word';
  const [text, setText] = useState('');
  const [hits, setHits] = useState<{ query: string; items: WordHit[] }>();
  const [found, setNote] = useState<Note>();
  const { hidden } = useTrash();
  const note = found && !hidden.has(found.id) ? found : undefined;
  const { busy, error, run, setError } = useAction();
  const input = useRef<HTMLInputElement>(null), result = useRef<HTMLElement>(null);

  // 從候選清單選字時，把解釋捲到看得到的位置
  useEffect(() => { if (note && hits) result.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [note?.id]);

  const open = async (title: string, language?: string) => { setNote(await api<Note>('/notes', 'POST', { title, language, reuse: true })); onSaved(); };
  const search = () => run(async () => {
    const query = text.trim();
    if (!query) return;
    if (mode === 'word') { await open(query); setHits(undefined); }
    else { const { items } = await api<{ items: WordHit[] }>('/lookup', 'POST', { text: query }); setNote(undefined); setHits({ query, items }); }
    // 查詢期間又打了別的字就留著
    setText((now) => (now.trim() === query ? '' : now));
    // 觸控裝置收起鍵盤才看得到結果；電腦則留在輸入框，直接打下一個
    if (matchMedia('(pointer: coarse)').matches) input.current?.blur(); else input.current?.focus();
  });
  const change = (m: Mode) => { setMode(m); localStorage.setItem('lookup-mode', m); setError(''); input.current?.focus(); };
  const next = () => { scrollTo({ top: 0 }); input.current?.focus(); };

  return (
    <>
      <form className="card lookup" role="search" onSubmit={(e) => { e.preventDefault(); search(); }}>
        {provider.configured && <Segments<Mode> value={mode} label={tr('查詢方式')} onChange={change} options={[['word', tr('查單字')], ['meaning', tr('用意思查')]]} />}
        <div className="lookup-box">
          <div className="lookup-input"><Icon name="search" />
            <input ref={input} value={text} onChange={(e) => setText(e.target.value)} aria-label={mode === 'word' ? tr('查單字') : tr('用意思查')} placeholder={mode === 'word' ? tr('輸入單字或句子') : tr('輸入中文意思')} maxLength={mode === 'word' ? 500 : 200} autoComplete="off" autoCapitalize="off" enterKeyHint="search" />
            {text && <button type="button" className="icon-btn" aria-label={tr('清除')} onClick={() => { setText(''); input.current?.focus(); }}><Icon name="close" size={18} /></button>}</div>
          <button className="btn primary" disabled={busy || !text.trim()}>{busy ? tr('查詢中…') : provider.configured ? tr('查詢') : tr('儲存')}</button>
        </div>
        <small>{!provider.configured ? tr('AI 尚未設定，先存成空白筆記。') : mode === 'word' ? tr('AI 解釋後自動存成筆記，查完可以直接輸入下一個。') : tr('AI 會列出對應的說法，點選後看完整解釋並存成筆記。')}</small>
        {!provider.configured && settings.user.role === 'admin' && <Link className="link" to="/settings/ai">{tr('設定 AI 金鑰')}</Link>}
        <ErrorText>{error}</ErrorText>
      </form>
      {hits && <section className="stack" aria-live="polite"><h2>{tr('「{0}」可以這樣說', hits.query)}</h2>
        <div className="card list">{hits.items.map((h) => <div key={h.language + h.word} className={note?.title === h.word && note.language === h.language ? 'hit on' : 'hit'}>
          <button type="button" disabled={busy} onClick={() => run(() => open(h.word, h.language))}><span><b lang={h.language}>{h.word}</b> <small>{[h.reading, langName(h.language)].filter(Boolean).join(' · ')}</small></span><p>{h.meaning}</p>{h.note && <small>{h.note}</small>}</button>
          <SpeakButton small text={h.word} lang={h.language} /></div>)}</div></section>}
      {note && <section className="card lookup-result" ref={result}>
        <NoteView key={note.id} note={note} auto={provider.configured} onChange={async () => { const fresh = await api<Note>(`/notes/${note.id}`); setNote((now) => (now?.id === fresh.id ? fresh : now)); onSaved(); }} />
        <button type="button" className="btn tonal" onClick={next}><Icon name="search" size={18} />{tr('查下一個')}</button></section>}
    </>
  );
}
