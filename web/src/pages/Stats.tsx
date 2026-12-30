import { useState } from 'react';
import { Link } from 'react-router';
import { api, type Stats } from '../api.ts';
import { CopyButton, ErrorText, Page, RefreshButton, Segments, useLoad } from '../ui.tsx';
import { tr } from '../i18n.ts';

const KINDS: Record<string, string> = { flashcard: tr('翻卡'), spelling: tr('拼字'), sentence: tr('造句'), pronunciation: tr('發音'), speaking: tr('口說'), listening: tr('聽力'), line_quiz: tr('LINE 測驗') };
const HEAT = ['#DDE3EA', '#B4CCE2', '#6E9BC2', '#2B5B84'];
const LEVELS: [string, number[], string][] = [[tr('新卡'), [0], '#C3D3E2'], [tr('學習中'), [1, 2], '#86ABCC'], [tr('熟悉'), [3, 4], '#2B5B84'], [tr('精通'), [5], '#14304A']];
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

function Growth({ data }: { data: Stats['growth'] }) {
  const [hover, setHover] = useState<number>();
  const W = 1000, H = 200, max = Math.max(4, ...data.map((d) => d.total));
  const x = (i: number) => (data.length === 1 ? W : (i / (data.length - 1)) * W), y = (v: number) => H - 8 - (v / max) * (H - 24);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)} ${y(d.total)}`).join(' ');
  const at = data[hover ?? data.length - 1];
  return (
    <>
      <div><b style={{ fontSize: 28 }}>{at.total}</b> <small>{hover === undefined ? tr('目前的筆記數') : tr('{0} 的筆記數', md(at.day))}</small></div>
      <svg viewBox={`-6 0 ${W + 12} ${H}`} role="img" aria-label={tr('筆記數從 {0} 成長到 {1}', data[0].total, data.at(-1)!.total)} style={{ width: '100%', touchAction: 'pan-y' }}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.min(data.length - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (data.length - 1))))); }} onPointerLeave={() => setHover(undefined)}>
        <line x1="0" x2={W} y1={H - 8} y2={H - 8} stroke="#D5DCE4" />
        <path d={`${line} L${W} ${H - 8} L${x(0)} ${H - 8} Z`} fill="rgba(43,91,132,.10)" /><path d={line} fill="none" stroke="#2B5B84" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(hover ?? data.length - 1)} cy={y(at.total)} r="6" fill="#2B5B84" stroke="#fff" strokeWidth="2" />
      </svg>
      <div className="row between"><small>{md(data[0].day)}</small><small>{md(data.at(-1)!.day)}</small></div>
    </>
  );
}

export function StatsPage() {
  const [range, setRange] = useState<'week' | '2m' | 'all'>('2m');
  const { data: s, error } = useLoad(() => api<Stats>(`/stats?range=${range}`), [range]);
  const byDay = new Map(s?.activity.map((a) => [a.day, a.n]));
  // 12 週，最後一欄是本週（週日開頭）
  const end = s ? Date.parse(s.today + 'T00:00:00Z') : 0;
  const total = 77 + new Date(end).getUTCDay() + 1;
  const cells = Array.from({ length: total }, (_, i) => { const day = new Date(end - (total - 1 - i) * 86400_000).toISOString().slice(0, 10); return { day, n: byDay.get(day) ?? 0 }; });
  const level = (l: number[]) => s?.mastery.filter((m) => l.includes(m.mastery)).reduce((a, m) => a + m.n, 0) ?? 0;
  return (
    <Page title={tr('學習進度')} right={<><Segments label={tr('期間')} value={range} onChange={setRange} options={[['week', tr('週')], ['2m', tr('2 個月')], ['all', tr('全部')]]} /><RefreshButton /></>}>
      <ErrorText>{error}</ErrorText>
      {s && <div className="cols">
        <section className="card span2"><div className="row between"><h2>{tr('筆記成長')}</h2><span className="ok-text">+{s.growth.at(-1)!.total - s.growth[0].total}</span></div><Growth data={s.growth} /></section>
        <section className="card"><h2>{tr('每日紀錄')}</h2>
          <div className="row wrap heat-row">
            <div className="heat" role="img" aria-label={tr('近 12 週學習 {0} 天', cells.filter((c) => c.n).length)}>{cells.map((c) => <i key={c.day} title={tr('{0}：{1} 次練習', md(c.day), c.n)} style={{ background: HEAT[c.n === 0 ? 0 : c.n < 10 ? 1 : c.n < 30 ? 2 : 3] }} />)}</div>
            <div className="stack"><span>{tr('近 12 週學習 {0} 天', cells.filter((c) => c.n).length)}</span><span>{tr('目前連續 {0} 天', s.streak)}</span><span>{tr('最長連續 {0} 天', s.longest)}</span></div>
          </div></section>
        <section className="card"><h2>{tr('掌握程度')}</h2>
          <div className="mastery" aria-hidden="true">{LEVELS.map(([n, l, c]) => level(l) > 0 && <span key={n} style={{ flex: level(l), background: c }} />)}</div>
          <div className="legend">{LEVELS.map(([n, l, c]) => <span key={n}><i style={{ background: c }} />{n} <b>{level(l)}</b></span>)}</div></section>
        <section className="card"><h2>{tr('各項練習')}</h2>
          {s.skills.length ? s.skills.map((k) => <div key={k.kind} className="row"><span style={{ width: 80 }}>{KINDS[k.kind]}</span><div className="bar grow">{k.score !== null && <i style={{ width: `${k.score}%` }} />}</div><small style={{ minWidth: 110, textAlign: 'right' }}>{tr('{0} 次', k.n)}{k.score !== null && tr(' · 平均 {0}', k.score)}</small></div>) : <p className="muted">{tr('這段期間還沒有練習紀錄。')}</p>}</section>
        <section className="card"><div className="row between"><h2>{tr('最常錯')}</h2>{s.totals.weak > 0 && <Link className="link" to="/notes?weak=1">{tr('全部 {0} 個', s.totals.weak)}</Link>}</div>
          {s.mistakes.length ? s.mistakes.map((m) => <div key={m.id} className="note-row"><Link to={`/notes/${m.id}`} className="grow">{m.title}</Link><span className="tag warm">{tr('錯 {0} 次', m.mistakes)}</span><CopyButton text={m.title} /></div>) : <p className="muted">{tr('還沒有答錯的紀錄。')}</p>}</section>
      </div>}
    </Page>
  );
}
