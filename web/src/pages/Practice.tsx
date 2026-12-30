import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api, type DiffPart, type Example, type Note } from '../api.ts';
import { canSpeak, speak, stopSpeaking, useListener } from '../speech.ts';
import { AddLink, CopyButton, Diff, Empty, ErrorText, Icon, LearningSwitch, Page, Segments, SpeakButton, useAction, useLoad, useShared } from '../ui.tsx';
import { Words } from '../words.tsx';
import { shuffle } from '../train.ts';
import { tr } from '../i18n.ts';

export function Mic({ listener, idle }: { listener: ReturnType<typeof useListener>; idle: string }) {
  const on = listener.state === 'listening';
  return <div className="mic-wrap"><button className={on ? 'mic on' : 'mic'} aria-label={on ? tr('停止錄音') : tr('開始錄音')} disabled={listener.state === 'working'} onClick={listener.toggle}><Icon name="mic" size={30} /></button><span aria-live="polite">{on ? tr('正在聽…再按一下結束') : listener.state === 'working' ? tr('辨識中…') : idle}</span></div>;
}

// ── 發音 ──
export function Pronounce() {
  const [params] = useSearchParams();
  const only = params.get('note');
  const { data, error } = useLoad(async () => (only ? [await api<Note>(`/notes/${only}`)] : shuffle((await api<{ items: Note[] }>('/notes?limit=200')).items).sort((a, b) => a.mastery - b.mastery).slice(0, 10)), [only]);
  const [i, setI] = useState(0);
  const note = data?.[i];
  if (!data) return <Page title={tr('發音練習')} back="/" narrow><ErrorText>{error}</ErrorText></Page>;
  if (!note) return <Page title={tr('發音練習')} back="/" narrow><Empty>{data.length ? <><h2>{tr('練完 {0} 個了！', data.length)}</h2><button className="btn primary" onClick={() => setI(0)}>{tr('再練一次')}</button></> : <><p>{tr('還沒有筆記可以練習。')}</p><AddLink /></>}</Empty></Page>;
  return <Page title={tr('發音練習')} back="/" narrow right={<small>{i + 1} / {data.length}</small>}><PronounceCard key={note.id + '-' + i} note={note} next={() => setI(i + 1)} last={i === data.length - 1} /></Page>;
}
function PronounceCard({ note, next, last }: { note: Note; next: () => void; last: boolean }) {
  const { settings } = useShared();
  const [res, setRes] = useState<{ score: number; parts: DiffPart[]; heard: string }>();
  const { error, run } = useAction();
  const listener = useListener(settings.general.stt, note.language, (heard) => { run(async () => setRes(await api('/practice/pronunciation', 'POST', { note_id: note.id, heard }))); });
  return <>
    <section className="card empty"><h2 className="note-title" lang={note.language}>{note.title} <CopyButton text={note.title} /></h2><span className="muted">{[note.data.phonetic, note.data.meaning].filter(Boolean).join(' · ')}</span>
      {canSpeak ? <div className="row"><button className="btn" onClick={() => speak(note.title, note.language)}><Icon name="sound" size={16} />{tr('標準發音')}</button><button className="btn" onClick={() => speak(note.title, note.language, 0.7)}>{tr('慢速 0.7×')}</button></div> : <small>{tr('這個瀏覽器不支援語音播放')}</small>}</section>
    {res && <section className="card" aria-live="polite"><div className="row"><span className="score">{res.score}</span><div className="stack"><b>{res.score === 100 ? tr('聽得很清楚！') : res.score >= 60 ? tr('差一點點，再試一次') : tr('再聽一次標準發音試試看')}</b><small>{tr('系統聽到：「{0}」', res.heard)}</small></div></div><Diff parts={res.parts} /><small>{tr('分數代表語音辨識聽懂的比例，不是逐個音素的發音評分。')}</small></section>}
    <ErrorText>{listener.error || error}</ErrorText>
    <Mic listener={listener} idle={res ? tr('再按一次重新錄音') : tr('按一下，跟著唸')} />
    <button className={res ? 'btn primary' : 'btn'} onClick={next}>{last ? tr('完成') : res ? tr('下一個') : tr('跳過')}</button>
  </>;
}

// ── 口說 ──
interface Msg { role: 'user' | 'assistant'; content: string; better?: string | null; why?: string | null; hint?: string | null }
interface Session { id: number; scenario: string; language: string; targets: string[]; messages: Msg[] }
const SCENES = [tr('咖啡店點餐'), tr('飯店入住'), tr('工作面試'), tr('問路'), tr('和同事閒聊週末'), tr('看醫生'), tr('機場報到'), tr('餐廳訂位')];
export function Speaking() {
  const { settings } = useShared();
  const [s, setS] = useState<Session>();
  const [own, setOwn] = useState('');
  const { busy, error, run } = useAction();
  const start = (scenario: string) => run(async () => { const x = await api<Session>('/speaking', 'POST', { scenario }); setS(x); speak(x.messages[0].content, x.language); });
  if (s) return <Talk key={s.id} s={s} setS={setS} quit={() => { stopSpeaking(); setS(undefined); }} />;
  const chat = settings.providers.find((p) => p.id === (settings.ai.tasks.chat ?? settings.ai.default))!;
  return <Page title={tr('口說練習')} back="/" narrow>
    <LearningSwitch />
    <p>{tr('選一個情境，AI 會扮演對方和你對話，並給你更自然的說法。')}</p>
    {!chat.configured && <Empty><p>{tr('口說對話需要先設定 AI 服務。')}</p>{settings.user.role === 'admin' && <Link className="btn primary" to="/settings/ai">{tr('前往設定')}</Link>}</Empty>}
    <div className="chips">{SCENES.map((x) => <button key={x} className="chip" disabled={busy || !chat.configured} onClick={() => start(x)}>{x}</button>)}</div>
    <form className="row" onSubmit={(e) => { e.preventDefault(); start(own); }}><input aria-label={tr('自訂情境')} placeholder={tr('或自己描述情境')} value={own} onChange={(e) => setOwn(e.target.value)} maxLength={200} /><button className="btn primary" disabled={busy || !own.trim() || !chat.configured}>{tr('開始')}</button></form>
    {busy && <p className="muted">{tr('準備對話中…')}</p>}<ErrorText>{error}</ErrorText>
  </Page>;
}
function Talk({ s, setS, quit }: { s: Session; setS: (s: Session) => void; quit: () => void }) {
  const { settings } = useShared();
  const nav = useNavigate();
  const [typing, setTyping] = useState(false), [text, setText] = useState(''), [hint, setHint] = useState(false);
  const [pending, setPending] = useState(''), [reply, setReply] = useState('');
  const { busy, error, run } = useAction();
  const end = useRef<HTMLDivElement>(null);
  const send = (t: string) => { setPending(t); run(async () => { 
    // 對方那句寫完就先播放，不用等更自然的說法和提示
    let spoken = false;
    const x = await api<Session>(`/speaking/${s.id}/turns`, 'POST', { text: t }, (p) => { setReply(p.reply); if (p.complete && !spoken) { spoken = true; speak(p.reply, s.language); } });
    setS(x); setText(''); setHint(false); if (!spoken) speak(x.messages.at(-1)!.content, x.language); }).finally(() => { setPending(''); setReply(''); }); };
  const listener = useListener(settings.general.stt, s.language, send);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [s.messages.length, pending, reply]);
  const said = s.messages.filter((m) => m.role === 'user').map((m) => m.content).join(' ').toLowerCase();
  return <Page title={s.scenario} narrow right={<button className="btn small" onClick={quit}>{tr('換情境')}</button>}>
    {s.targets.length > 0 && <div className="row wrap"><small>{tr('試著用到')}</small>{s.targets.map((t) => { const ok = said.includes(t.toLowerCase()); return <span key={t} className={ok ? 'tag done with-copy' : 'tag brand with-copy'}>{t}{ok && ' ✓'} <CopyButton tiny text={t} /></span>; })}</div>}
    <div className="stack lg" aria-live="polite">{s.messages.map((m, i) => m.role === 'assistant'
      ? <div key={i} className="row"><SpeakButton small text={m.content} lang={s.language} /><div className="bubble"><Words text={m.content} lang={s.language} /></div><CopyButton text={m.content} /></div>
      : <div key={i} className="stack lg"><div className="me row"><CopyButton text={m.content} /><div className="bubble">{m.content}</div></div>{m.better && <div className="card better"><small>{tr('更自然的說法')}</small><b><Words text={m.better} lang={s.language} /></b>{m.why && <span>{m.why}</span>}<div className="row"><SpeakButton small text={m.better} lang={s.language} /><CopyButton text={m.better} /><button className="btn small" disabled={busy} onClick={() => run(async () => { const n = await api<Note>('/notes', 'POST', { title: m.better }); nav(`/notes/${n.id}`, { state: { explain: true } }); })}>{tr('存成筆記')}</button></div></div>}</div>)}
      {pending && <><div className="me row"><div className="bubble">{pending}</div></div>{reply ? <div className="row"><div className="bubble">{reply}</div></div> : <small>{tr('AI 思考中…')}</small>}</>}</div>
    {hint && s.messages.at(-1)?.hint && <div className="card better">{s.messages.at(-1)!.hint}</div>}
    <ErrorText>{listener.error || error}</ErrorText>
    {typing ? <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text); }}><input autoFocus aria-label={tr('輸入回答')} value={text} onChange={(e) => setText(e.target.value)} /><button className="btn primary" disabled={busy || !text.trim()}>{tr('送出')}</button></form> : !busy && <Mic listener={listener} idle={tr('按一下開始說')} />}
    <div className="actions"><button className="btn" onClick={() => setHint(!hint)}><Icon name="bulb" size={16} />{tr('提示')}</button><button className="btn" onClick={() => setTyping(!typing)}>{typing ? tr('改用說的') : tr('改用打字')}</button></div>
    <div ref={end} />
  </Page>;
}

// ── 聽力 ──
type Mode = 'dictation' | 'choice' | 'passage';
export function Listening() {
  const [mode, setMode] = useState<Mode>('dictation');
  return <Page title={tr('聽力練習')} back="/" narrow><Segments label={tr('聽力模式')} value={mode} onChange={(m) => { stopSpeaking(); setMode(m); }} options={[['dictation', tr('聽寫')], ['choice', tr('聽選意思')], ['passage', tr('聽短文')]]} />
    {!canSpeak ? <Empty>{tr('這個瀏覽器不支援語音播放，請改用 Chrome、Edge 或 Safari。')}</Empty> : mode === 'dictation' ? <Dictation /> : mode === 'choice' ? <Choice /> : <Passage />}</Page>;
}
function Player({ text, lang, label }: { text: string; lang: string; label: string }) {
  const [rate, setRate] = useState(1);
  useEffect(() => stopSpeaking, []);
  return <section className="card player"><div className="row between"><div className="row"><small>{label}</small>{[0.75, 1].map((r) => <button key={r} className="btn small" aria-pressed={rate === r} onClick={() => setRate(r)}>{r}×</button>)}</div><button className="round" aria-label={tr('播放{0}', label)} onClick={() => speak(text, lang, rate)}><Icon name="sound" /></button></div></section>;
}
interface Item { text: string; translation: string; lang: string; note_id?: number }
function DictationSet({ items, onDone }: { items: Item[]; onDone: () => void }) {
  const [i, setI] = useState(0), [answer, setAnswer] = useState('');
  const [res, setRes] = useState<{ score: number; parts: DiffPart[] }>();
  const { busy, error, run } = useAction();
  const it = items[i];
  if (!it) return <Empty><h2>{tr('完成了！')}</h2><button className="btn primary" onClick={onDone}>{tr('再來一組')}</button></Empty>;
  return <><Player label={tr('這一句')} text={it.text} lang={it.lang} />
    <form className="card" onSubmit={(e) => { e.preventDefault(); if (res) { setI(i + 1); setAnswer(''); setRes(undefined); return; } run(async () => setRes(await api('/practice/dictation', 'POST', { expected: it.text, answer, note_id: it.note_id }))); }}>
      <label className="field">{tr('聽寫第 {0} / {1} 句', i + 1, items.length)}<textarea rows={2} value={answer} readOnly={!!res} onChange={(e) => setAnswer(e.target.value)} spellCheck={false} autoCapitalize="off" /></label>
      {res && <div className="stack" aria-live="polite"><Diff parts={res.parts} /><span><Words text={it.text} lang={it.lang} /> <CopyButton tiny text={it.text} /></span><span className="muted">{it.translation}</span><small>{tr('正確率 {0}%（橘色寫錯、綠色漏聽、刪除線多寫）', res.score)}</small></div>}
      <ErrorText>{error}</ErrorText><button className="btn primary" disabled={busy || (!res && !answer.trim())}>{res ? tr('下一句') : tr('對答案')}</button></form></>;
}
function Dictation() {
  const { data, error, reload } = useLoad(() => api<{ items: Note[] }>('/notes?limit=200'), []);
  const [round, setRound] = useState(0);
  const items = useMemo(() => shuffle((data?.items ?? []).flatMap((n): Item[] => { const ex: Example[] = n.data.examples ?? []; return ex.length ? ex.map((e) => ({ ...e, lang: n.language, note_id: n.id })) : [{ text: n.title, translation: n.data.meaning ?? '', lang: n.language, note_id: n.id }]; })).slice(0, 8), [data]);
  if (!data) return <ErrorText>{error}</ErrorText>;
  return items.length ? <DictationSet key={round} items={items} onDone={() => { reload(); setRound(round + 1); }} /> : <Empty><p>{tr('還沒有筆記可以出題。')}</p><AddLink /></Empty>;
}
function Choice() {
  const { data, error, reload } = useLoad(() => api<{ note_id: number; title: string; language: string; answer: string; options: string[] }[]>('/practice/listening-quiz'), []);
  const [i, setI] = useState(0), [pick, setPick] = useState('');
  const { error: e2, run } = useAction();
  const q = data?.[i];
  if (!data) return error ? <ErrorText>{error}</ErrorText> : <p className="muted">{tr('出題中…')}</p>;
  if (!data.length) return <Empty><p>{tr('至少要有兩則填了「意思」的同語言筆記才能出題。')}</p><AddLink /></Empty>;
  if (!q) return <Empty><h2>{tr('完成了！')}</h2><button className="btn primary" onClick={() => { setI(0); reload(); }}>{tr('再來一組')}</button></Empty>;
  return <><Player label={tr('題目')} text={q.title} lang={q.language} /><section className="card"><b>{tr('聽到的是哪個意思？ ')}{i + 1} / {data.length}</b>
    {q.options.map((o) => <button key={o} className={`btn ${pick && o === q.answer ? 'easy' : pick === o ? 'again' : ''}`} style={{ whiteSpace: 'normal' }} disabled={!!pick} onClick={() => { setPick(o); run(() => api('/practice/listening-quiz', 'POST', { note_id: q.note_id, choice: o })); }}>{o}</button>)}
    {pick && <><p aria-live="polite">{pick === q.answer ? tr('答對了！') : tr('答案是')} <b>{q.title}</b> <CopyButton tiny text={q.title} />：{q.answer}</p><button className="btn primary" onClick={() => { setPick(''); setI(i + 1); }}>{tr('下一題')}</button></>}<ErrorText>{e2}</ErrorText></section></>;
}
function Passage() {
  const [p, setP] = useState<{ title: string; language: string; sentences: Example[]; notes: { id: number; title: string }[] }>();
  const [subs, setSubs] = useState(false);
  const { busy, error, run } = useAction();
  const make = () => run(async () => { setP(undefined); setSubs(false); setP(await api('/practice/passage', 'POST', {})); });
  if (!p) return <Empty><LearningSwitch /><p>{tr('AI 會用你的筆記寫一篇短文，聽完再逐句聽寫。')}</p><button className="btn primary" disabled={busy} onClick={make}>{busy ? tr('寫短文中…') : tr('產生短文')}</button><ErrorText>{error}</ErrorText></Empty>;
  return <><div className="row between"><h2>{p.title}</h2><button className="btn small" aria-pressed={subs} onClick={() => setSubs(!subs)}>{subs ? tr('字幕 開') : tr('字幕 關')}</button></div>
    <Player text={p.sentences.map((s) => s.text).join(' ')} lang={p.language} label={tr('整篇短文')} />
    {subs && <section className="card">{p.sentences.map((s, i) => <p key={i}><Words text={s.text} lang={p.language} /> <CopyButton tiny text={s.text} /><br /><small>{s.translation}</small></p>)}</section>}
    <DictationSet items={p.sentences.map((s) => ({ ...s, lang: p.language }))} onDone={make} />
    <div className="row wrap"><small>{tr('用到你的筆記')}</small>{p.notes.map((n) => <span key={n.id} className="tag with-copy"><Link to={`/notes/${n.id}`}>{n.title}</Link><CopyButton tiny text={n.title} /></span>)}</div></>;
}
