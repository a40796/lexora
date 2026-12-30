import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, type Rating, type ReviewCard } from '../api.ts';
import { AddLink, CopyButton, ErrorText, Icon, Page, Segments, SpeakButton, useAction, useLoad } from '../ui.tsx';
import { Words } from '../words.tsx';
import { norm } from '../train.ts';
import { tr } from '../i18n.ts';

type Mode = 'flashcard' | 'spelling' | 'sentence';
const LABEL: Record<Rating, string> = { again: tr('重來'), hard: tr('困難'), good: tr('記得'), easy: tr('簡單') };
/** 伺服器回傳「2 天」這種標籤，換成介面語言 */
const interval = (s: string) => { const n = parseInt(s); return s.endsWith('分') ? tr('{0} 分鐘後', n) : s.endsWith('個月') ? tr('{0} 個月後', n) : tr('{0} 天後', n); };

export function Review() {
  const { data, error, reload } = useLoad(() => api<ReviewCard[]>('/review'), []);
  const [mode, setMode] = useState<Mode>('flashcard');
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [fix, setFix] = useState<{ score: number; corrected: string; comment: string }>();
  const { busy, error: e2, run, setError } = useAction();
  const started = useRef(Date.now());
  const [sec, setSec] = useState(0);
  useEffect(() => { const t = setInterval(() => setSec(Math.floor((Date.now() - started.current) / 1000)), 1000); return () => clearInterval(t); }, []);
  const card = data?.[i];
  const reset = () => { setOpen(false); setText(''); setFix(undefined); setError(''); };
  const rate = (rating: Rating) => run(async () => { await api(`/review/${card!.id}`, 'POST', { rating, kind: mode }); reset(); setI(i + 1); });

  if (!data) return <Page title={tr('複習')}><ErrorText>{error}</ErrorText></Page>;
  if (!card) return (
    <Page title={tr('複習')} narrow><div className="card empty">
      <h2>{data.length ? tr('完成了 {0} 張卡片！', data.length) : tr('目前沒有要複習的卡片')}</h2>
      <p className="muted">{tr('到期的卡片會自動出現在這裡。')}</p>
      <div className="row wrap"><button className="btn" onClick={() => { setI(0); reset(); reload(); }}>{tr('重新檢查')}</button><Link className="btn" to="/review/pick">{tr('自選單字')}</Link>{data.length ? <Link className="btn primary" to="/stats">{tr('看學習進度')}</Link> : <AddLink />}</div>
    </div></Page>
  );
  const hidden = mode === 'spelling' && !open;
  const right = norm(text) === norm(card.title);
  const ex = card.data.examples?.[0];
  return (
    <Page title={tr('複習')} narrow right={<><b>{i + 1} / {data.length}</b><small>{String(Math.floor(sec / 60)).padStart(2, '0')}:{String(sec % 60).padStart(2, '0')}</small></>}>
      <div className="bar"><i style={{ width: `${(i / data.length) * 100}%` }} /></div>
      <div className="actions"><Link className="btn tonal" to="/review/pick"><Icon name="check" size={18} />{tr('自選單字')}</Link><Link className="btn tonal" to="/review/train"><Icon name="mic" size={18} />{tr('記憶訓練')}</Link></div>
      <Segments label={tr('練習模式')} value={mode} onChange={(m) => { setMode(m); reset(); }} options={[['flashcard', tr('翻卡')], ['spelling', tr('拼字')], ['sentence', tr('AI 造句')]]} />
      <section className="flash">
        <span className={card.mistakes >= 2 ? 'tag warm' : 'tag brand'}>{card.mistakes >= 2 && <>{tr('常錯 · ')}</>}{card.reps ? tr('第 {0} 次複習', card.reps + 1) : tr('新卡')}</span>
        {hidden
          ? <><span className="word">{card.data.meaning || tr('（這張卡沒有意思，請聽發音）')}</span><SpeakButton text={card.title} lang={card.language} /></>
          : <><span className="word" lang={card.language}>{card.title}</span>{card.data.phonetic && <span className="muted">{card.data.phonetic}</span>}<span className="tools"><SpeakButton small text={card.title} lang={card.language} /><CopyButton text={card.title} /></span></>}
        {!open && mode === 'flashcard' && <span className="muted">{tr('先想想意思，再顯示答案')}</span>}
        {open && <div className="answer">
          {mode === 'spelling' && <span className={right ? 'ok-text' : 'error'}>{right ? tr('拼對了！') : (text ? tr('你寫的是「{0}」', text) : tr('你沒有作答'))}</span>}
          <b>{card.data.meaning || tr('還沒有填意思')}</b>
          {ex && <span><Words text={ex.text} lang={card.language} /> <CopyButton tiny text={ex.text} /><br /><span className="muted">{ex.translation}</span></span>}
          {fix && <div className="card better"><b>{tr('{0} 分', fix.score)}</b>{fix.corrected && <span>{fix.corrected} <CopyButton tiny text={fix.corrected} /></span>}<span>{fix.comment}</span></div>}
        </div>}
      </section>
      <ErrorText>{e2}</ErrorText>
      {!open && mode === 'flashcard' && <button className="btn dark block" onClick={() => setOpen(true)}>{tr('顯示答案')}</button>}
      {!open && mode === 'spelling' && <form className="row" onSubmit={(e) => { e.preventDefault(); setOpen(true); }}><input aria-label={tr('拼字')} autoFocus autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('拼出這個單字')} /><button className="btn dark">{tr('對答案')}</button></form>}
      {!open && mode === 'sentence' && <form className="stack lg" onSubmit={(e) => { e.preventDefault(); run(async () => { setFix(await api('/practice/sentence', 'POST', { note_id: card.id, sentence: text })); setOpen(true); }); }}>
        <textarea aria-label={tr('造句')} rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('用「{0}」造一個句子', card.title)} /><button className="btn dark" disabled={busy || !text.trim()}>{busy ? tr('批改中…') : tr('請 AI 批改')}</button></form>}
      {open && <div className="ratings">{(Object.keys(LABEL) as Rating[]).map((r) => <button key={r} className={r} disabled={busy} onClick={() => rate(r)}>{LABEL[r]}<small>{interval(card.previews[r])}</small></button>)}</div>}
    </Page>
  );
}
