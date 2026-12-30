import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { OfflineError, api, forget, langName, type DiffPart, type Session, type Settings, type Template } from './api.ts';
import { Auth } from './pages/Auth.tsx';
import { canSpeak, speak } from './speech.ts';
import { APP_NAME, TAGLINE } from '../../brand.ts';
import { LANGS, lang, setLang, tr, type Lang } from './i18n.ts';

const paths: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  book: <><path d="M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z" /><path d="M4 17a3 3 0 0 1 3-3h11" /></>,
  cards: <><rect x="3" y="6" width="14" height="14" rx="2" /><path d="M7 3h12a2 2 0 0 1 2 2v12" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  back: <path d="m15 18-6-6 6-6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  sound: <><path d="M11 5 6 9H3v6h3l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  chat: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />,
  ear: <><path d="M3 14v-2a9 9 0 0 1 18 0v2" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /></>,
  spark: <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />,
  flame: <path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5.5 1-8.5z" />,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></>,
  up: <path d="m6 15 6-6 6 6" />, down: <path d="m6 9 6 6 6-6" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  layout: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 10h16M10 10v10" /></>,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7L12 6.3M14 10a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 0 0 5.7 5.7L12 17.7" />,
  users: <><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M16 4.3a4 4 0 0 1 0 7.4M18 14.5a7 7 0 0 1 4 6.5" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.3-4L3 10M4 13a8 8 0 0 0 14.3 4l2.7-3" /><path d="M3 4v6h6M21 20v-6h-6" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  bulb: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" />,
};
export const Icon = ({ name, size = 22 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
);

// ── 共用資料 ──
interface Shared { settings: Settings; setSettings: (s: Settings) => void; templates: Template[]; reloadTemplates: () => Promise<void> }
const Ctx = createContext<Shared>(null!);
export const useShared = () => useContext(Ctx);
export function SharedProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>();
  const [templates, setTemplates] = useState<Template[]>();
  const [error, setError] = useState('');
  const [login, setLogin] = useState<Session>();
  const reloadTemplates = useCallback(async () => setTemplates(await api('/templates')), []);
  const load = useCallback(async () => {
    setError('');
    try {
      const session = await api<Session>('/session');
      if (!session.user || location.pathname === '/reset') { if (!session.user) await forget(); return setLogin(session); }
      if (location.pathname === '/register') return location.replace('/');
      if (JSON.parse(localStorage.getItem('settings') ?? 'null')?.user?.id !== session.user.id) await forget();
      const s = await api<Settings>('/settings'); localStorage.setItem('settings', JSON.stringify({ ...s, providers: s.providers.map((p) => ({ ...p, key: '' })) })); setSettings(s); await reloadTemplates(); setLogin(undefined);
    }
    catch (e: any) {
      // 離線或伺服器沒開時，用上次的設定（不含金鑰）開啟，仍可瀏覽快取的筆記
      const saved = localStorage.getItem('settings');
      if (e instanceof OfflineError && saved) { setSettings(JSON.parse(saved)); reloadTemplates().catch(() => setTemplates([])); } else setError(e.message);
    }
  }, []);
  useEffect(() => {
    // 登入過期時重新確認，會改顯示登入畫面
    const need = () => load();
    window.addEventListener('need-login', need);
    load();
    return () => window.removeEventListener('need-login', need);
  }, []);
  if (login) return <Auth session={login} />;
  if (error) return <div className="center"><p>{error}</p><button className="btn primary" onClick={load}>{tr('重試')}</button></div>;
  if (!settings || !templates) return <div className="center muted">{tr('載入中…')}</div>;
  return <Ctx.Provider value={{ settings, setSettings, templates, reloadTemplates }}>{children}</Ctx.Provider>;
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [n, setN] = useState(0);
  useEffect(() => {
    let on = true;
    fn().then((d) => { if (on) { setData(d); setError(''); } }, (e) => on && setError(e.message));
    return () => { on = false; };
  }, [...deps, n]);
  return { data, error, setData, reload: () => setN((x) => x + 1) };
}
/** 執行按鈕動作，統一處理忙碌與錯誤狀態 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}

export const ErrorText = ({ children }: { children?: string }) => (children ? <p className="error" role="alert">{children}</p> : null);

export function Page({ title, back, right, children, narrow }: { title: string; back?: string; right?: ReactNode; children: ReactNode; narrow?: boolean }) {
  const nav = useNavigate();
  return (
    <main className={narrow ? 'page narrow' : 'page'}>
      <header className="page-head">
        {back && <button className="icon-btn" aria-label={tr('返回')} onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav(back))}><Icon name="back" /></button>}
        <h1>{title}</h1>
        <div className="right">{right}</div>
      </header>
      {children}
    </main>
  );
}
/** 有新版網頁就先等它裝好；離線或太久沒回應就算了，直接重新載入 */
async function updateApp() {
  const reg = await navigator.serviceWorker?.getRegistration();
  await reg?.update();
  const next = reg?.installing ?? reg?.waiting;
  if (next) await new Promise<void>((done) => { const check = () => { if (next.state === 'activated' || next.state === 'redundant') done(); }; next.addEventListener('statechange', check); check(); });
}
/** 加到手機主畫面後沒有瀏覽器的重新整理，所以自己放一個 */
export function RefreshButton() {
  const [busy, setBusy] = useState(false);
  const refresh = async () => { setBusy(true); await Promise.race([updateApp().catch(() => {}), new Promise((done) => setTimeout(done, 6000))]); location.reload(); };
  return <button type="button" className={busy ? 'icon-btn refresh spin' : 'icon-btn refresh'} aria-label={tr('重新整理')} title={tr('重新整理')} aria-busy={busy} disabled={busy} onClick={refresh}><Icon name="refresh" size={20} /></button>;
}
export const SpeakButton = ({ text, lang, small }: { text: string; lang: string; small?: boolean }) =>
  canSpeak ? <button type="button" className={small ? 'round small' : 'round'} aria-label={tr('播放「{0}」', text.slice(0, 40))} onClick={(e) => { e.stopPropagation(); speak(text, lang); }}><Icon name="sound" size={small ? 16 : 22} /></button> : null;

/** 複製單字或句子；放在 label 或連結旁邊也不會觸發它們 */
export function CopyButton({ text, tiny }: { text: string; tiny?: boolean }) {
  const [state, setState] = useState<'' | 'ok' | 'bad'>('');
  useEffect(() => { if (!state) return; const t = setTimeout(() => setState(''), 1600); return () => clearTimeout(t); }, [state]);
  const label = state === 'ok' ? tr('已複製') : state === 'bad' ? tr('無法複製') : tr('複製「{0}」', text.slice(0, 40));
  return <button type="button" className={`copy ${tiny ? 'tiny' : ''} ${state}`} aria-label={label} title={label} onClick={async (e) => {
    e.preventDefault(); e.stopPropagation();
    try { await navigator.clipboard.writeText(text); setState('ok'); } catch { setState('bad'); }
  }}><Icon name={state === 'ok' ? 'check' : state === 'bad' ? 'close' : 'copy'} size={tiny ? 14 : 18} /></button>;
}

export function Segments<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="segments" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div>;
}
export const Switch = ({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" disabled={disabled} onClick={() => onChange(!on)}><span /></button>
);
export const Diff = ({ parts }: { parts: DiffPart[] }) => (
  <p className="diff">{parts.map((p, i) => <span key={i} className={p.status} title={p.heard ? tr('你的作答：{0}', p.heard) : undefined}>{p.status === 'extra' ? <s>{p.word}</s> : p.word}</span>)}</p>
);
export const Empty = ({ children }: { children: ReactNode }) => <div className="card empty">{children}</div>;
export const AddLink = () => <Link className="btn primary" to="/notes/new">{tr('新增第一則筆記')}</Link>;

export function dueLabel(iso: string) {
  const due = new Date(iso), now = new Date();
  if (due <= now) return tr('現在');
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const n = Math.round((day(due) - day(now)) / 86400_000);
  return n === 0 ? tr('今天') : n === 1 ? tr('明天') : `${due.getMonth() + 1}/${due.getDate()}`;
}

const SHORT: Record<Lang, string> = { 'zh-Hant': '中', en: 'EN', ja: '日' };
export const Brand = () => <div className="brand"><i><Icon name="book" size={18} /></i><div><b>{APP_NAME}</b><small>{TAGLINE[lang]}</small></div></div>;
/** 介面語言 */
export const LangSwitch = () => (
  <div className="segments lang" role="group" aria-label={tr('介面語言')}>{(Object.keys(LANGS) as Lang[]).map((k) => <button key={k} type="button" lang={k} title={LANGS[k]} aria-label={LANGS[k]} aria-pressed={k === lang} onClick={() => k !== lang && setLang(k)}>{SHORT[k]}</button>)}</div>
);
/** 目前在學的語言；只有一種時不顯示 */
export function LearningSwitch() {
  const { settings: { general: g }, setSettings } = useShared();
  const { busy, error, run } = useAction();
  if (g.languages.length < 2) return null;
  return <><div className="chips" role="group" aria-label={tr('學習語言')}>{g.languages.map((l) => <button key={l} type="button" className="chip" disabled={busy} aria-pressed={l === g.language} onClick={() => run(async () => setSettings(await api('/settings/general', 'PUT', { language: l })))}>{langName(l)}</button>)}</div><ErrorText>{error}</ErrorText></>;
}
