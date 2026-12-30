import { useDeferredValue, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, type Note, type Tags } from '../api.ts';
import { AddLink, CopyButton, Empty, ErrorText, Page, RefreshButton, dueLabel, useLoad, useShared } from '../ui.tsx';
import { DeleteButton, useTrash } from '../trash.tsx';
import { NoteRow, Source } from './Today.tsx';
import { NoteView } from './Note.tsx';
import { whenLabel } from './Tags.tsx';
import { tr } from '../i18n.ts';

const PAGE = 50;
export function Notebook() {
  const { templates } = useShared();
  const { hidden, version } = useTrash();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const query = useDeferredValue(q);
  const template = params.get('template') ?? '', source = params.get('source') ?? '', weak = params.get('weak') ?? '', tag = params.get('tag') ?? '', when = params.get('when') ?? '';
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<number>();
  const search = new URLSearchParams(Object.entries({ q: query, template, source, weak, tag, when }).filter(([, v]) => v)).toString();
  useEffect(() => setLimit(PAGE), [search]);
  const { data, error, reload } = useLoad(() => api<{ items: Note[]; total: number }>(`/notes?limit=${limit}&${search}`), [search, limit, version]);
  const items = data?.items.filter((n) => !hidden.has(n.id)) ?? [], total = data ? data.total - (data.items.length - items.length) : 0;
  const { data: marks, reload: reloadMarks } = useLoad(() => api<Tags>('/tags'), [version]);
  const changed = () => { reload(); reloadMarks(); };
  // 時間標籤只列出有筆記的；從筆記點進來的單一日期也要看得到
  const times: [string, number?][] = marks ? [...(['today', 'yesterday', 'week'] as const).map((w): [string, number] => [w, marks.recent[w]]), ...marks.months.slice(0, 12).map((m): [string, number] => [m.month, m.n])].filter(([, n]) => n) : [];
  if (when && !times.some(([w]) => w === when)) times.unshift([when]);
  const mine: { name: string; n?: number }[] = [...(marks?.tags ?? [])];
  if (tag && !mine.some((t) => t.name === tag)) mine.unshift({ name: tag });
  const toggle = (k: string, v: string) => setParams((p) => { p.get(k) === v ? p.delete(k) : p.set(k, v); return p; }, { replace: true });
  const current = items.find((n) => n.id === selected) ?? items[0];
  const name = (n: Note) => templates.find((t) => t.id === n.template_id)?.name;

  return (
    <Page title={tr('筆記本')} right={<><a className="btn" href={`/api/notes.csv?${search}`} download>{tr('匯出 CSV')}</a><Link className="btn primary" to="/notes/new">{tr('新增筆記')}</Link><RefreshButton /></>}>
      <div className="toolbar"><input type="search" aria-label={tr('搜尋筆記')} placeholder={tr('搜尋單字、意思或例句')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips">
        <button className="chip" aria-pressed={!template && !source && !weak && !tag && !when} onClick={() => setParams({}, { replace: true })}>{tr('全部')}</button>
        {templates.map((t) => <button key={t.id} className="chip" aria-pressed={template === String(t.id)} onClick={() => toggle('template', String(t.id))}>{tr(t.name)}</button>)}
        <button className="chip" aria-pressed={source === 'line'} onClick={() => toggle('source', 'line')}>{tr('來源：LINE')}</button>
        <button className="chip warm" aria-pressed={!!weak} onClick={() => toggle('weak', '1')}>{tr('常錯')}</button>
      </div></div>
      {(times.length > 0 || mine.length > 0) && <div className="tag-rows">
        {times.length > 0 && <div className="tag-row" role="group" aria-label={tr('時間標籤')}><small>{tr('時間#nav')}</small>{times.map(([w, n]) => <button key={w} className="chip small" aria-pressed={when === w} onClick={() => toggle('when', w)}>{whenLabel(w)}{n !== undefined && <i>{n}</i>}</button>)}</div>}
        {mine.length > 0 && <div className="tag-row" role="group" aria-label={tr('標籤')}><small>{tr('標籤')}</small>{mine.map((t) => <button key={t.name} className="chip small" aria-pressed={tag === t.name} onClick={() => toggle('tag', t.name)}>#{t.name}{t.n !== undefined && <i>{t.n}</i>}</button>)}</div>}
      </div>}
      <ErrorText>{error}</ErrorText>
      {data && !items.length && <Empty>{search ? tr('沒有符合條件的筆記。') : <><p>{tr('筆記本還是空的。')}</p><AddLink /></>}</Empty>}
      {data && items.length > 0 && <>
        <div className="row between"><small>{tr('{0} 則筆記', total)}</small><Link className="link" to={`/review/pick?${search}`}>{tr('選幾個來複習')}</Link></div>
        <div className="notebook">
          <div className="card list cards">{items.map((n) => <NoteRow key={n.id} note={n} />)}</div>
          <div className="card table">
            <table>
              <thead><tr><th>{tr('內容')}</th><th>{tr('意思')}</th><th className="hide-mid">{tr('範本')}</th><th className="hide-mid">{tr('來源')}</th><th>{tr('熟練度')}</th><th>{tr('下次複習')}</th></tr></thead>
              <tbody>{items.map((n) => (
                <tr key={n.id} className={n.id === current?.id ? 'sel' : ''} onClick={() => setSelected(n.id)}>
                  <th scope="row"><button aria-pressed={n.id === current?.id}>{n.title}</button> <CopyButton tiny text={n.title} /><DeleteButton tiny note={n} /></th><td>{n.data.meaning}</td><td className="hide-mid nowrap">{tr(name(n) ?? '')}</td><td className="hide-mid"><Source note={n} /></td>
                  <td className="nowrap">{n.mistakes >= 2 ? <span className="tag warm">{tr('{0} / 5 · 常錯', n.mastery)}</span> : `${n.mastery} / 5`}</td><td className="nowrap">{dueLabel(n.due_at)}</td>
                </tr>))}</tbody>
            </table>
          </div>
          {current && <section className="card notebook-detail" key={current.id}><NoteView note={current} onChange={changed} /></section>}
        </div>
        {data.items.length < data.total && limit < 200 && <button className="btn" onClick={() => setLimit(Math.min(200, limit + PAGE))}>{tr('載入更多')}</button>}
        {data.total > 200 && limit >= 200 && <small>{tr('只顯示最新 200 則，請用搜尋縮小範圍。')}</small>}
      </>}
    </Page>
  );
}
