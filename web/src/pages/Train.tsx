import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api, type DiffPart, type Note, type Tags } from '../api.ts';
import { canSpeak, speak, stopSpeaking, useListener } from '../speech.ts';
import { AddLink, Diff, Empty, ErrorText, Icon, Page, Segments, SpeakButton, useAction, useLoad, useShared } from '../ui.tsx';
import { useTrash } from '../trash.tsx';
import { Words } from '../words.tsx';
import { again, cloze, isRight, plan, type Step } from '../train.ts';
import { Mic } from './Practice.tsx';
import { whenLabel } from './Tags.tsx';
import { tr } from '../i18n.ts';

const MAX = 30;

// ── 自選單字 ──
export function Pick() {
  const nav = useNavigate();
  const { hidden } = useTrash();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const query = useDeferredValue(q);
  const [ids, setIds] = useState<number[]>([]);
  const due = params.has('due'), weak = params.get('weak') ?? '', tag = params.get('tag') ?? '', when = params.get('when') ?? '', template = params.get('template') ?? '', source = params.get('source') ?? '';
  const search = new URLSearchParams(Object.entries({ q: query, weak, tag, when, template, source }).filter(([, v]) => v)).toString();
  const { data, error } = useLoad(() => api<{ items: Note[] }>(`/notes?limit=200&${search}`), [search]);
  const { data: marks } = useLoad(() => api<Tags>('/tags'), []);
  const items = (data?.items ?? []).filter((n) => !hidden.has(n.id) && (!due || new Date(n.due_at).getTime() <= Date.now()));
  const only = (k: string, v: string) => setParams(params.get(k) === v ? {} : { [k]: v }, { replace: true });
  const flip = (id: number) => setIds((now) => (now.includes(id) ? now.filter((x) => x !== id) : now.length < MAX ? [...now, id] : now));
  const all = items.length > 0 && items.every((n) => ids.includes(n.id));
  const every = () => setIds((now) => (all ? now.filter((x) => !items.some((n) => n.id === x)) : [...new Set([...now, ...items.map((n) => n.id)])].slice(0, MAX)));
  return (
    <Page title={tr('自選單字')} back="/review" narrow>
      <input type="search" aria-label={tr('搜尋筆記')} placeholder={tr('搜尋單字、意思或例句')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips">
        <button className="chip" aria-pressed={![...params.keys()].some((k) => k !== 'q')} onClick={() => setParams({}, { replace: true })}>{tr('全部')}</button>
        <button className="chip" aria-pressed={due} onClick={() => only('due', '1')}>{tr('到期')}</button>
        <button className="chip warm" aria-pressed={!!weak} onClick={() => only('weak', '1')}>{tr('常錯')}</button>
        {(['today', 'week'] as const).map((w) => <button key={w} className="chip" aria-pressed={when === w} onClick={() => only('when', w)}>{whenLabel(w)}</button>)}
        {marks?.tags.map((t) => <button key={t.name} className="chip" aria-pressed={tag === t.name} onClick={() => only('tag', t.name)}>#{t.name}</button>)}
      </div>
      <ErrorText>{error}</ErrorText>
      {data && !items.length && <Empty><p>{tr('沒有符合條件的筆記。')}</p><AddLink /></Empty>}
      {items.length > 0 && <>
        <div className="row between"><small>{tr('一次最多 {0} 個，10 個左右最容易記住', MAX)}</small><button className="link" onClick={every}>{all ? tr('取消全選') : tr('全選')}</button></div>
        <div className="card list">{items.map((n) => { const on = ids.includes(n.id); return <label key={n.id} className={on ? 'pick on' : 'pick'}>
          <input type="checkbox" checked={on} disabled={!on && ids.length >= MAX} onChange={() => flip(n.id)} /><span className="stack grow"><b lang={n.language}>{n.title}</b><small>{n.data.meaning || tr('還沒有解釋')}</small></span>{n.mistakes >= 2 && <span className="tag warm">{tr('常錯')}</span>}</label>; })}</div></>}
      <div className="pick-bar"><button className="btn primary block" disabled={!ids.length} onClick={() => nav(`/review/train?ids=${ids.join(',')}`)}>{ids.length ? tr('開始複習 {0} 個單字', ids.length) : tr('先勾選要複習的單字')}</button></div>
    </Page>
  );
}

// ── 記憶訓練 ──
export function Train() {
  const [params] = useSearchParams();
  const ids = params.get('ids') ?? '';
  const [round, setRound] = useState(0);
  const { data, error } = useLoad(() => api<Note[]>(ids ? `/review?ids=${ids}` : '/review'), [ids, round]);
  const [only, setOnly] = useState<Note[]>();
  if (!data) return <Page title={tr('記憶訓練')} back="/review" narrow><ErrorText>{error}</ErrorText></Page>;
  const notes = only ?? data;
  if (!notes.length) return <Page title={tr('記憶訓練')} back="/review" narrow><Empty><h2>{tr('目前沒有要複習的卡片')}</h2><Link className="btn primary" to="/review/pick">{tr('自選單字')}</Link></Empty></Page>;
  return <Session key={`${ids}-${round}`} notes={notes} onAgain={(list) => { setOnly(list); setRound(round + 1); }} />;
}

const TITLE = { shadow: tr('跟讀'), recall: tr('回想'), write: tr('默寫') };
const HELP = { shadow: tr('聽一次，跟著唸出來'), recall: tr('先自己想出這個字並唸出來，再看答案'), write: tr('把單字寫出來') };
function Session({ notes, onAgain }: { notes: Note[]; onAgain: (list: Note[]) => void }) {
  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const [steps, setSteps] = useState<Step[]>(() => plan(notes));
  const [at, setAt] = useState(0);
  const [missed, setMissed] = useState<ReadonlySet<number>>(new Set());
  const { busy, error, run } = useAction();
  const step = steps[at], note = step && byId.get(step.id);
  useEffect(() => { stopSpeaking(); scrollTo({ top: 0 }); return stopSpeaking; }, [at]);

  if (!step || !note) {
    const wrong = notes.filter((n) => missed.has(n.id));
    return <Page title={tr('記憶訓練')} back="/review" narrow><div className="card empty">
      <h2>{tr('練完 {0} 個了！', notes.length)}</h2>
      <p className="muted">{wrong.length ? tr('有 {0} 個曾經答錯，過兩天會再出現。', wrong.length) : tr('全部一次答對！')}</p>
      {wrong.length > 0 && <div className="chips">{wrong.map((n) => <Link key={n.id} className="tag warm" to={`/notes/${n.id}`} lang={n.language}>{n.title}</Link>)}</div>}
      <div className="row wrap">{wrong.length > 0 && <button className="btn primary" onClick={() => onAgain(wrong)}>{tr('再練答錯的')}</button>}<Link className="btn" to="/review/pick">{tr('選其他單字')}</Link></div>
    </div></Page>;
  }
  const next = (ok: boolean) => run(async () => {
    const bad = ok ? missed : new Set([...missed, step.id]);
    const list = ok ? steps : again(steps, at);
    // 這個字的最後一題答對後才更新排程，中途離開也會保留已經練完的字
    if (!list.slice(at + 1).some((s) => s.id === step.id)) await api(`/review/${step.id}/train`, 'POST', { missed: bad.has(step.id) });
    setMissed(bad); setSteps(list); setAt(at + 1);
  });
  const props = { note, next, busy, wrong: missed.has(note.id) };
  return (
    <Page title={tr('記憶訓練')} back="/review" narrow right={<small>{at + 1} / {steps.length}</small>}>
      <div className="bar"><i style={{ width: `${(at / steps.length) * 100}%` }} /></div>
      <div className="stack"><b>{TITLE[step.kind]}</b><small>{HELP[step.kind]}</small></div>
      {step.kind === 'shadow' ? <Shadow key={at} {...props} /> : step.kind === 'recall' ? <Recall key={at} {...props} /> : <Write key={at} {...props} />}
      <ErrorText>{error}</ErrorText>
    </Page>
  );
}
interface StepProps { note: Note; next: (ok: boolean) => void; busy: boolean; wrong: boolean }
const Meaning = ({ note }: { note: Note }) => <span className="word small">{note.data.meaning || tr('（這張卡沒有意思，請聽發音）')}</span>;

function Shadow({ note, next, busy }: StepProps) {
  const { settings } = useShared();
  const example = note.data.examples?.find((e: { text?: string }) => e.text);
  const [part, setPart] = useState<'word' | 'example'>('word');
  const text: string = part === 'word' ? note.title : example.text;
  const [res, setRes] = useState<{ score: number; parts: DiffPart[]; heard: string }>();
  const { error, run } = useAction();
  const listener = useListener(settings.general.stt, note.language, (heard) => { run(async () => setRes(await api('/practice/pronunciation', 'POST', { note_id: note.id, heard, text }))); });
  // 進來先播一次；切到例句也播
  useEffect(() => { speak(text, note.language); }, [text]);
  return <>
    {example && <Segments label={tr('跟讀內容')} value={part} onChange={(p) => { setPart(p); setRes(undefined); }} options={[['word', tr('單字')], ['example', tr('例句')]]} />}
    <section className="flash train">
      <span className={part === 'word' ? 'word' : 'word small'} lang={note.language}>{part === 'word' ? note.title : <Words text={text} lang={note.language} />}</span>
      <span className="muted">{part === 'word' ? [note.data.phonetic, note.data.meaning].filter(Boolean).join(' · ') : example.translation}</span>
      {canSpeak ? <div className="row"><button className="btn" onClick={() => speak(text, note.language)}><Icon name="sound" size={16} />{tr('再聽一次')}</button><button className="btn" onClick={() => speak(text, note.language, 0.7)}>{tr('慢速 0.7×')}</button></div> : <small>{tr('這個瀏覽器不支援語音播放')}</small>}
      {res && <div className="answer" aria-live="polite"><b>{tr('{0} 分', res.score)} · {res.score === 100 ? tr('聽得很清楚！') : res.score >= 60 ? tr('差一點點，再試一次') : tr('再聽一次標準發音試試看')}</b><Diff parts={res.parts} /><small>{tr('系統聽到：「{0}」', res.heard)}</small></div>}
    </section>
    <ErrorText>{listener.error || error}</ErrorText>
    <Mic listener={listener} idle={res ? tr('再按一次重新錄音') : tr('按一下，跟著唸')} />
    <button className={res ? 'btn primary' : 'btn'} disabled={busy} onClick={() => next(true)}>{res ? tr('下一個') : tr('唸好了，下一個')}</button>
  </>;
}

/** 記法只在這次開著網頁時記得，不寫進筆記 */
const tips = new Map<number, string>();
function Tip({ note }: { note: Note }) {
  const { settings } = useShared();
  const [tip, setTip] = useState(tips.get(note.id));
  const { busy, error, run } = useAction();
  if (!settings.providers.some((p) => p.id === (settings.ai.tasks.explain ?? settings.ai.default) && p.configured)) return null;
  return <div className="card better" aria-live="polite">{tip ? <><small>{tr('AI 想的記法')}</small><span>{tip}</span></>
    : <button className="btn small" disabled={busy} onClick={() => run(async () => { const r = await api<{ tip: string }>('/practice/mnemonic', 'POST', { note_id: note.id }); tips.set(note.id, r.tip); setTip(r.tip); })}><Icon name="bulb" size={16} />{busy ? tr('想記法中…') : tr('幫我想個記法')}</button>}<ErrorText>{error}</ErrorText></div>;
}
function Answer({ note, short }: { note: Note; short?: boolean }) {
  const ex = short ? undefined : note.data.examples?.[0];
  return <div className="answer"><span className="word small" lang={note.language}>{note.title}</span><span className="row center-row">{note.data.phonetic && <span className="muted">{note.data.phonetic}</span>}<SpeakButton small text={note.title} lang={note.language} /></span>
    {ex?.text && <span><Words text={ex.text} lang={note.language} /><br /><span className="muted">{ex.translation}</span></span>}</div>;
}

function Recall({ note, next, busy, wrong }: StepProps) {
  const [open, setOpen] = useState(false), [forgot, setForgot] = useState(false);
  return <>
    <section className="flash train"><Meaning note={note} />{!note.data.meaning && <SpeakButton text={note.title} lang={note.language} />}{open && <Answer note={note} />}</section>
    {(forgot || (open && wrong)) && <Tip note={note} />}
    {!open ? <button className="btn dark block" onClick={() => { setOpen(true); speak(note.title, note.language); }}>{tr('顯示答案')}</button>
      : forgot ? <button className="btn primary block" disabled={busy} onClick={() => next(false)}>{tr('看過了，等一下再考我')}</button>
        : <div className="actions"><button className="btn" onClick={() => setForgot(true)}>{tr('沒想起來')}</button><button className="btn primary" disabled={busy} onClick={() => next(true)}>{tr('想起來了')}</button></div>}
  </>;
}

function Write({ note, next, busy, wrong }: StepProps) {
  const gap = useMemo(() => cloze(note.title, note.data.examples), [note]);
  const [text, setText] = useState(''), [done, setDone] = useState<boolean>();
  const go = useRef<HTMLButtonElement>(null);
  const check = (ok: boolean) => { setDone(ok); speak(note.title, note.language); };
  // 按 Enter 對答案，再按一次就到下一題
  useEffect(() => { if (done !== undefined) go.current?.focus(); }, [done]);
  return <>
    <section className="flash train"><Meaning note={note} />
      {gap ? <span lang={note.language}>{gap.before}<span className="gap">{done === undefined ? '' : note.title}</span>{gap.after}<br /><span className="muted">{gap.translation}</span></span> : <SpeakButton text={note.title} lang={note.language} />}
      {done !== undefined && <><span className={done ? 'ok-text' : 'error'} role="status">{done ? tr('拼對了！') : text.trim() ? tr('你寫的是「{0}」', text) : tr('你沒有作答')}</span><Answer note={note} short={!!gap} /></>}</section>
    {done === false || (done && wrong) ? <Tip note={note} /> : null}
    {done === undefined ? <form className="stack lg" onSubmit={(e) => { e.preventDefault(); if (text.trim()) check(isRight(text, note)); }}>
      <input aria-label={tr('默寫')} autoFocus autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off" lang={note.language} value={text} onChange={(e) => setText(e.target.value)} placeholder={gap ? tr('填入空格裡的單字') : tr('拼出這個單字')} />
      <div className="actions"><button type="button" className="btn" onClick={() => check(false)}>{tr('想不起來')}</button><button className="btn primary" disabled={!text.trim()}>{tr('對答案')}</button></div></form>
      : <button ref={go} className="btn primary block" disabled={busy} onClick={() => next(done)}>{done ? tr('下一個') : tr('看過了，等一下再考我')}</button>}
  </>;
}
