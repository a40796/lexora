import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, forget, type Admin, type Settings } from '../api.ts';
import { ErrorText, Icon, Page, Segments, Switch, useAction, useLoad, useShared } from '../ui.tsx';
import { locale, tr } from '../i18n.ts';

export function AccountPage() {
  const { settings } = useShared();
  // 用量會變動，每次打開都重新讀取
  const { user, usage } = useLoad(() => api<Settings>('/settings'), []).data ?? settings;
  const pw = useAction(), out = useAction(), del = useAction();
  const [done, setDone] = useState('');
  const [removing, setRemoving] = useState(false);
  const leave = async () => { await forget(); location.href = '/'; };
  const change = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = Object.fromEntries(new FormData(form));
    setDone('');
    if (f.password !== f.again) return pw.setError(tr('兩次輸入的密碼不一樣'));
    pw.run(async () => { await api('/account/password', 'PUT', { current: f.current, password: f.password }); form.reset(); setDone(tr('密碼已更新，其他裝置需要重新登入。')); });
  };
  return (
    <Page title={tr('帳號#nav')} back="/settings" narrow>
      <section className="card">
        <div className="row between wrap"><div className="stack"><b className="break">{user.email}</b><small>{user.role === 'admin' ? tr('管理者') : tr('今天已用 AI {0} / {1} 次', usage.used, usage.limit)}</small></div>
          <button className="btn" disabled={out.busy} onClick={() => out.run(async () => { await api('/logout', 'POST'); await leave(); })}>{tr('登出')}</button></div>
        <button className="link" disabled={out.busy} onClick={() => out.run(async () => { await api('/account/logout-others', 'POST'); setDone(tr('其他裝置都已登出。')); })}>{tr('登出其他裝置')}</button>
        <ErrorText>{out.error}</ErrorText>
        {done && <p className="ok-text" role="status">{done}</p>}
      </section>
      <form className="card" onSubmit={change}>
        <h2>{tr('更換密碼')}</h2>
        <input type="hidden" name="username" autoComplete="username" value={user.email} readOnly />
        <label className="field">{tr('目前的密碼')}<input name="current" type="password" autoComplete="current-password" required /></label>
        <label className="field">{tr('新密碼（至少 10 個字）')}<input name="password" type="password" minLength={10} maxLength={200} autoComplete="new-password" required /></label>
        <label className="field">{tr('再輸入一次密碼')}<input name="again" type="password" autoComplete="new-password" required /></label>
        <ErrorText>{pw.error}</ErrorText>
        <button className="btn primary" disabled={pw.busy}>{tr('更換密碼')}</button>
      </form>
      {user.role !== 'admin' && <section className="card">
        <h2>{tr('刪除帳號')}</h2><small>{tr('會刪除你的全部筆記、進度和 LINE 綁定，無法復原。需要備份的話，請先到筆記本匯出 CSV。')}</small>
        {removing ? <form className="stack lg" onSubmit={(e) => { e.preventDefault(); const current = new FormData(e.currentTarget).get('current'); del.run(async () => { await api('/account/delete', 'POST', { current }); await leave(); }); }}>
          <label className="field">{tr('輸入密碼確認刪除')}<input name="current" type="password" autoComplete="current-password" required autoFocus /></label>
          <ErrorText>{del.error}</ErrorText>
          <div className="actions"><button type="button" className="btn" onClick={() => setRemoving(false)}>{tr('取消')}</button><button className="btn danger" disabled={del.busy}>{tr('永久刪除')}</button></div></form>
          : <button className="btn danger" onClick={() => setRemoving(true)}>{tr('刪除我的帳號')}</button>}
      </section>}
    </Page>
  );
}

function CopyLink({ url }: { url: string }) {
  const [ok, setOk] = useState(false);
  return <span className="row"><input readOnly value={url} aria-label={tr('連結')} onFocus={(e) => e.target.select()} /><button type="button" className="btn tonal" onClick={() => navigator.clipboard.writeText(url).then(() => setOk(true), () => {})}>{ok ? tr('已複製') : tr('複製')}</button></span>;
}

export function UsersPage() {
  const { data, error, setData } = useLoad(() => api<Admin>('/admin'), []);
  const { settings } = useShared();
  const { busy, error: e2, run } = useAction();
  const [link, setLink] = useState<{ note: string; url: string }>();
  const [limit, setLimit] = useState<string>();
  if (settings.user.role !== 'admin') return <Page title={tr('使用者')} back="/settings" narrow><p>{tr('只有管理者可以使用')}</p></Page>;
  const call = (path: string, method: string, body?: object) => run(async () => setData(await api(path, method, body)));
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' });
  return (
    <Page title={tr('使用者')} back="/settings">
      <ErrorText>{error || e2}</ErrorText>
      {link && <section className="card" role="status"><p>{link.note}</p><CopyLink key={link.url} url={link.url} /></section>}
      {data && <><div className="cols">
        <section className="card"><h2>{tr('誰可以註冊')}</h2>
          <Segments label={tr('誰可以註冊')} value={data.site.registration} options={[['closed', tr('關閉')], ['invite', tr('邀請制')], ['open', tr('任何人')]]}
            onChange={(registration) => { if (registration !== 'open' || confirm(tr('任何人都能註冊並使用你的 AI 服務，而且系統不會驗證 Email。確定開放？'))) call('/admin/site', 'PUT', { registration }); }} />
          <small>{{ closed: tr('只有現有的帳號可以登入。'), invite: tr('要有你給的邀請連結才能註冊，每個連結只能用一次，7 天內有效。'), open: tr('任何人都能註冊。系統不會驗證 Email。') }[data.site.registration]}</small>
          {data.site.registration === 'invite' && <button className="btn primary" disabled={busy} onClick={() => run(async () => { const r = await api<Admin & { code: string }>('/admin/invites', 'POST'); setData(r); setLink({ note: tr('邀請連結已建立，只會顯示這一次。複製後傳給對方：'), url: `${location.origin}/register#${r.code}` }); })}>{tr('建立邀請連結')}</button>}
          {data.invites.map((i) => <div key={i.id} className="row between"><small>{tr('{0} 建立，{1} 到期，還沒使用', day(i.created_at), day(i.expires_at))}</small><button className="link" disabled={busy} onClick={() => call(`/admin/invites/${i.id}`, 'DELETE')}>{tr('撤銷')}</button></div>)}
        </section>
        <form className="card" onSubmit={(e) => { e.preventDefault(); call('/admin/site', 'PUT', { dailyAiLimit: Number(limit) }).then(() => setLimit(undefined)); }}><h2>{tr('AI 用量')}</h2>
          <label className="field">{tr('每人每天可用 AI 次數')}<span className="row"><input type="number" min={0} max={100000} step={1} required value={limit ?? data.site.dailyAiLimit} onChange={(e) => setLimit(e.target.value)} /><button className="btn" disabled={busy || limit === undefined}>{tr('儲存')}</button></span></label>
          <small>{tr('解釋、批改、對話、短文和雲端語音辨識各算一次。管理者不受限制，填 0 代表其他人不能用 AI。')}</small></form>
      </div>
      <section className="stack lg"><h2>{tr('全部 {0} 個帳號', data.users.length)}</h2>
        <div className="card list">{data.users.map((u) => (
          <div key={u.id} className="row between wrap">
            <span className="stack"><b className="break">{u.name ? `${u.name} · ` : ''}{u.email}</b><small>{[u.role === 'admin' && tr('管理者'), u.disabled && tr('已停用'), tr('{0} 則筆記', u.notes), tr('今天用 AI {0} 次', u.ai_today), u.last_active ? tr('最近練習 {0}', day(u.last_active)) : tr('還沒有練習')].filter(Boolean).join(' · ')}</small></span>
            <span className="row">
              <button className="btn small" disabled={busy} onClick={() => run(async () => { const { token } = await api<{ token: string }>(`/admin/users/${u.id}/reset`, 'POST'); setLink({ note: tr('{0} 的重設密碼連結，24 小時內有效，只能用一次：', u.email), url: `${location.origin}/reset#${token}` }); scrollTo({ top: 0 }); })}>{tr('重設密碼')}</button>
              {u.role !== 'admin' && <><Switch on={!u.disabled} label={tr('允許 {0} 登入', u.email)} disabled={busy} onChange={(on) => call(`/admin/users/${u.id}`, 'PUT', { disabled: !on })} />
                <button className="icon-btn" disabled={busy} aria-label={tr('刪除 {0}', u.email)} title={tr('刪除 {0}', u.email)} onClick={() => confirm(tr('確定刪除 {0}？這個人的全部筆記和進度都會刪除，無法復原。', u.email)) && call(`/admin/users/${u.id}`, 'DELETE')}><Icon name="trash" size={18} /></button></>}
            </span></div>))}</div></section></>}
      <Link className="link" to="/settings/ai">{tr('AI 與語音服務 ›')}</Link>
    </Page>
  );
}
