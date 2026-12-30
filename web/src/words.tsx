import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type KeyboardEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { api, type Note, type WordGloss } from './api.ts';
import { CopyButton, ErrorText, Icon, SpeakButton, useAction, useShared } from './ui.tsx';
import { tr } from './i18n.ts';

type Tapped = { word: string; text: string; at: number; language: string; el: HTMLElement };
let tapped: Tapped | undefined;
const listeners = new Set<() => void>();
const open = (next?: Tapped) => { tapped = next; listeners.forEach((f) => f()); };
/** 點過的字先記著，再點一次不用重問 AI */
const seen = new Map<string, WordGloss>();
const MAX = 400;

export interface Piece { text: string; at: number; word: boolean }
/** 把句子切成單字；mixed 是中文說明裡夾著外文，只有外文的部分可以點 */
export function pieces(text: string, language: string, mixed = false): Piece[] {
  if (!('Segmenter' in Intl)) return [{ text, at: 0, word: false }];
  const foreign = /^ja/i.test(language) ? /[\p{sc=Hiragana}\p{sc=Katakana}]/u : /^(?!.*[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]).*\p{L}/u;
  return [...new Intl.Segmenter(language, { granularity: 'word' }).segment(text)].map((s) => ({ text: s.segment, at: s.index, word: !!s.isWordLike && /\p{L}/u.test(s.segment) && (!mixed || foreign.test(s.segment)) }));
}

/** 可以點單字看翻譯的文字 */
export function Words({ text, lang, mixed }: { text: string; lang: string; mixed?: boolean }) {
  const { settings } = useShared();
  const ready = settings.providers.some((p) => p.id === (settings.ai.tasks.explain ?? settings.ai.default) && p.configured) && !/^zh/i.test(lang);
  const list = useMemo(() => (ready ? pieces(text, lang, mixed) : []), [text, lang, mixed, ready]);
  if (!ready) return <>{text}</>;
  const pick = (e: MouseEvent | KeyboardEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.word-tap');
    if (!el) return;
    const p = list[Number(el.dataset.i)];
    // 長文只送這個字前後的內容
    const from = Math.max(0, p.at - MAX / 2);
    e.preventDefault(); e.stopPropagation();
    open({ word: p.text, text: text.slice(from, from + MAX), at: p.at - from, language: lang, el });
  };
  return <span lang={mixed ? undefined : lang} onClick={pick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') pick(e); }}>
    {list.map((p, i) => (p.word ? <span key={i} data-i={i} className="word-tap" role="button" tabIndex={0}>{p.text}</span> : p.text))}</span>;
}

/** 點單字後出現在旁邊的翻譯；點別的地方、按 Esc 或換頁就關掉 */
export function WordCard() {
  const t = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => tapped);
  const { key } = useLocation();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => () => open(), [key]);
  useEffect(() => {
    if (!t) return;
    t.el.classList.add('on');
    const out = (e: PointerEvent) => { const at = e.target as HTMLElement; if (!box.current?.contains(at) && !at.closest?.('.word-tap')) open(); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { open(); t.el.focus({ preventScroll: true }); } };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc);
    return () => { t.el.classList.remove('on'); document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [t]);
  // 放在單字的上方或下方，不超出畫面左右
  useLayoutEffect(() => {
    if (!t || !box.current) return;
    const r = t.el.getClientRects()[0] ?? t.el.getBoundingClientRect(), up = r.bottom > innerHeight * 0.55;
    const width = document.documentElement.clientWidth, s = box.current.style;
    s.left = `${Math.max(12, Math.min(r.left, width - box.current.offsetWidth - 12)) + scrollX}px`;
    s.top = `${(up ? r.top - 8 : r.bottom + 8) + scrollY}px`;
    s.transform = up ? 'translateY(-100%)' : '';
  }, [t]);
  return t ? <div className="card word-card" role="dialog" aria-label={tr('「{0}」的翻譯', t.word)} ref={box}><Gloss key={`${t.language}|${t.at}|${t.text}`} t={t} /></div> : null;
}

function Gloss({ t }: { t: Tapped }) {
  const id = JSON.stringify([t.language, t.at, t.text]);
  const [g, setG] = useState(() => seen.get(id));
  const [saved, setSaved] = useState<Note>();
  const { busy, error, run } = useAction();
  const load = () => run(async () => { const x = await api<WordGloss>('/gloss', 'POST', { word: t.word, text: t.text, at: t.at, language: t.language }); seen.set(id, x); setG(x); });
  useEffect(() => { if (!g) load(); }, []);
  const word = g?.word ?? t.word;
  return <>
    <div className="row between"><div className="stack"><b className="word-head" lang={t.language}>{word}</b>{g && <small>{[g.reading, g.word !== t.word && tr('句中：{0}', t.word)].filter(Boolean).join(' · ')}</small>}</div>
      <span className="tools"><SpeakButton small text={word} lang={t.language} /><CopyButton text={word} /><button type="button" className="copy" aria-label={tr('關閉#nav')} onClick={() => open()}><Icon name="close" size={18} /></button></span></div>
    <div aria-live="polite">{g ? <><p>{g.meaning}</p>{g.note && <small>{g.note}</small>}</> : busy && <small>{tr('翻譯中…')}</small>}</div>
    <ErrorText>{error}</ErrorText>
    {!g && error && <button type="button" className="btn small" disabled={busy} onClick={load}>{tr('重試')}</button>}
    {g && (saved ? <Link className="btn small tonal" to={`/notes/${saved.id}`} state={{ explain: true }}><Icon name="check" size={16} />{tr('已存成筆記，看完整解釋')}</Link>
      : <button type="button" className="btn small" disabled={busy} onClick={() => run(async () => setSaved(await api<Note>('/notes', 'POST', { title: g.word, language: t.language, reuse: true, data: { meaning: g.meaning, phonetic: g.reading } })))}>{busy ? tr('儲存中…') : tr('存成筆記')}</button>)}
  </>;
}
