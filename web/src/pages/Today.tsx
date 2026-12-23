import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, type Note, type Stats } from '../api.ts';
import { Brand, CopyButton, ErrorText, Icon, useAction, useLoad, useShared } from '../ui.tsx';
import { locale, tr } from '../i18n.ts';

export const Source = ({ note }: { note: Note }) => <span className="source"><i className={`dot ${note.source}`} />{note.source === 'line' ? 'LINE' : tr('網頁')}</span>;
export const NoteRow = ({ note }: { note: Note }) => (
  <div className="note-row"><Link to={`/notes/${note.id}`} className="stack grow"><b>{note.title}</b><p>{note.data.meaning || tr('還沒有解釋')}</p></Link><Source note={note} /><CopyButton text={note.title} /></div>
);

export function Today() {
  const { settings } = useShared();
  const nav = useNavigate();
  const [text, setText] = useState('');
  const { busy, error, run } = useAction();
  const { data: s, error: e1 } = useLoad(() => api<Stats>('/stats'), []);
  const { data: recent } = useLoad(() => api<{ items: Note[] }>('/notes?limit=4'), []);
  const now = new Date(), h = now.getHours();
  const hello = h < 5 ? tr('晚安') : h < 12 ? tr('早安') : h < 18 ? tr('午安') : tr('晚安');
  const provider = settings.providers.find((p) => p.id === (settings.ai.tasks.explain ?? settings.ai.default))!;
  const done = s?.totals.done_today ?? 0, due = s?.totals.due ?? 0;
  const add = (ai: boolean) => run(async () => { const n = await api<Note>('/notes', 'POST', { title: text }); nav(`/notes/${n.id}`, { state: { explain: ai } }); });

  return (
    <main className="page">
      <Brand />
      <header className="row between today-head">
        <div className="stack"><small>{now.toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'long' })}</small><h1>{settings.general.displayName ? tr('{0}，{1}', hello, settings.general.displayName) : hello}</h1></div>
        <div className="row">
          {!!s?.streak && <span className="streak"><Icon name="flame" size={16} />{tr('連續 {0} 天', s.streak)}</span>}
          <Link to="/settings" className="icon-btn" aria-label={tr('設定')}><Icon name="gear" /></Link>
        </div>
      </header>
      <ErrorText>{e1}</ErrorText>
      <div className="cols">
          <section className="card hero">
            <div className="row between"><div className="stack"><small>{tr('今天要複習')}</small><div><strong>{due}</strong>{tr('張卡片')}</div></div>{due > 0 && <small>{tr('約 {0} 分鐘', Math.max(1, Math.round(due / 3)))}</small>}</div>
            <div className="bar"><i style={{ width: `${done + due ? (done / (done + due)) * 100 : 0}%` }} /></div>
            <small>{tr('今天已複習 {0} 張 · 新卡 {1} 張', done, s?.totals.fresh ?? 0)}</small>
            <Link className="btn primary" to={due || !s ? '/review' : '/notes/new'}>{due || !s ? tr('開始複習') : tr('新增筆記')}</Link>
          </section>
          <form className="card quick" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add(provider.configured); }}>
            <label htmlFor="quick"><b>{tr('新增單字或句子')}</b> <small>{provider.configured ? tr('· AI 解釋後自動存成筆記') : tr('· AI 尚未設定，先存成空白筆記')}</small></label>
            <div className="row"><input id="quick" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('例如：resilient')} maxLength={500} autoComplete="off" />
              <button className="btn dark" disabled={busy || !text.trim()}>{provider.configured && <Icon name="spark" size={16} />}{busy ? tr('處理中…') : provider.configured ? tr('解釋') : tr('儲存')}</button></div>
            {!provider.configured && settings.user.role === 'admin' && <Link className="link" to="/settings/ai">{tr('設定 AI 金鑰')}</Link>}
            <ErrorText>{error}</ErrorText>
          </form>
      </div>
          <section className="trio" aria-label={tr('練習')}>
            <Link className="card" to="/pronounce"><span><Icon name="mic" size={18} /></span>{tr('發音#nav')}<small>{tr('跟著唸')}</small></Link>
            <Link className="card" to="/speaking"><span><Icon name="chat" size={18} /></span>{tr('口說')}<small>{tr('AI 對話')}</small></Link>
            <Link className="card" to="/listening"><span><Icon name="ear" size={18} /></span>{tr('聽力')}<small>{tr('聽寫與選擇')}</small></Link>
          </section>
          <section className="stack">
            <div className="row between"><h2>{tr('最近的筆記')}</h2><Link className="link" to="/notes">{tr('全部')}</Link></div>
            <div className="card list two">{recent?.items.length ? recent.items.map((n) => <NoteRow key={n.id} note={n} />) : <p className="muted">{tr('還沒有筆記，從上面新增第一則吧。')}</p>}</div>
          </section>
    </main>
  );
}
