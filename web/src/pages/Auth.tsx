import { useState, type FormEvent } from 'react';
import { api, type Session } from '../api.ts';
import { ErrorText, LangSwitch, useAction } from '../ui.tsx';
import { lang, tr } from '../i18n.ts';
import { APP_NAME, TAGLINE } from '../../../brand.ts';

type Mode = 'login' | 'register' | 'setup' | 'reset';
const PATHS: Record<string, Mode> = { '/register': 'register', '/reset': 'reset' };

/** 邀請碼與重設代碼放在網址 # 後面，不會傳到伺服器或留在紀錄裡 */
export function Auth({ session }: { session: Session }) {
  const wanted = PATHS[location.pathname];
  const [mode, setMode] = useState<Mode>(wanted === 'reset' ? 'reset' : session.setup ? 'setup' : wanted ?? 'login');
  const { busy, error, run, setError } = useAction();
  const code = decodeURIComponent(location.hash.slice(1));
  const fresh = mode !== 'login';
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (fresh && f.password !== f.again) return setError(tr('兩次輸入的密碼不一樣'));
    run(async () => {
      await api('/' + mode, 'POST', { ...f, again: undefined, ...(mode === 'reset' && { token: code }) });
      // 整頁重新載入，網址裡的代碼也一起清掉
      location.replace(PATHS[location.pathname] ? '/' : location.pathname + location.search);
    });
  };
  const go = (m: Mode) => { setError(''); setMode(m); };
  const title = { login: tr('登入'), register: tr('建立帳號'), setup: tr('建立管理者帳號'), reset: tr('設定新密碼') }[mode];
  return (
    <main className="center auth">
      <LangSwitch /><h1>{APP_NAME}</h1><p className="tagline">{TAGLINE[lang]}</p>
      <form key={mode} className="card" onSubmit={submit}>
        <h2>{title}</h2>
        {mode === 'setup' && <small>{tr('現有的筆記、範本、進度和設定都會歸到這個帳號。')}</small>}
        {mode === 'setup' && session.needsKey && <label className="field">{tr('目前的登入密碼')}<input name="key" type="password" autoComplete="off" required autoFocus /><small>{tr('就是之前用來登入這個網站的密碼，用來確認是你本人。')}</small></label>}
        {mode === 'register' && session.registration === 'invite' && <label className="field">{tr('邀請碼')}<input name="invite" defaultValue={code} autoComplete="off" autoCapitalize="off" spellCheck={false} required /></label>}
        {(mode === 'register' || mode === 'setup') && <label className="field">{tr('稱呼（可不填）')}<input name="name" maxLength={40} autoComplete="nickname" /></label>}
        {mode !== 'reset' && <label className="field">Email<input name="email" type="email" autoComplete="username" autoCapitalize="off" required autoFocus={mode === 'login'} /></label>}
        <label className="field">{fresh ? tr('密碼（至少 10 個字）') : tr('密碼')}<input name="password" type="password" minLength={fresh ? 10 : undefined} maxLength={200} autoComplete={fresh ? 'new-password' : 'current-password'} required /></label>
        {fresh && <label className="field">{tr('再輸入一次密碼')}<input name="again" type="password" autoComplete="new-password" required /></label>}
        <ErrorText>{error}</ErrorText>
        <button className="btn primary" disabled={busy}>{busy ? tr('處理中…') : title}</button>
        {mode === 'login' && <small>{tr('忘記密碼？請向管理者要一個重設連結。')}</small>}
      </form>
      {mode === 'login' && session.registration !== 'closed' && <button className="link" onClick={() => go('register')}>{session.registration === 'invite' ? tr('有邀請碼？建立帳號') : tr('還沒有帳號？建立帳號')}</button>}
      {(mode === 'register' || mode === 'reset') && !session.setup && <button className="link" onClick={() => go('login')}>{tr('已經有帳號？登入')}</button>}
    </main>
  );
}
