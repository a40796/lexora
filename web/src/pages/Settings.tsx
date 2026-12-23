import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { LANGUAGES, PROVIDERS, api, langName, type ProviderId, type Settings, type Task } from '../api.ts';
import { hasVoice } from '../speech.ts';
import { ErrorText, Icon, Page, Switch, useAction, useLoad, useShared } from '../ui.tsx';
import { LANGS, lang, serverText, setLang, tr, type Lang } from '../i18n.ts';

export function SettingsHome() {
  const { settings, setSettings } = useShared();
  const g = settings.general, admin = settings.user.role === 'admin';
  const [name, setName] = useState(g.displayName);
  const { error, run } = useAction();
  const save = (p: Partial<Settings['general']>) => run(async () => setSettings(await api('/settings/general', 'PUT', p)));
  return (
    <Page title={tr('設定')} back="/" narrow>
      <ErrorText>{error}</ErrorText>
      <section className="card">
        <label className="field">{tr('稱呼')}<input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== g.displayName && save({ displayName: name })} placeholder={tr('首頁問候用')} /></label>
        <label className="field">{tr('介面語言')}<select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>{Object.entries(LANGS).map(([k, v]) => <option key={k} value={k} lang={k}>{v}</option>)}</select></label>
      </section>
      <LearningLanguages save={save} />
      <nav className="card list" aria-label={tr('更多設定')}><Link to="/settings/account">{tr('帳號 ›')}</Link>{admin && <Link to="/settings/users">{tr('使用者 ›')}</Link>}<Link to="/templates">{tr('筆記格式 ›')}</Link>{admin && <Link to="/settings/ai">{tr('AI 與語音服務 ›')}</Link>}<Link to="/settings/line">{tr('LINE 連結 ›')}</Link></nav>
    </Page>
  );
}

function LearningLanguages({ save }: { save: (p: Partial<Settings['general']>) => Promise<void> }) {
  const { settings: { general: g }, setSettings } = useShared();
  const { busy, error, run } = useAction();
  const [other, setOther] = useState(false), [code, setCode] = useState('');
  const add = (c: string) => save({ languages: [...g.languages, c] });
  return (
    <section className="card">
      <div className="stack"><h2>{tr('學習語言')}</h2><small>{tr('選取的是目前在學的語言，口說、短文與新筆記都會用它。首頁和 LINE 新增的內容會依文字自動判斷語言。')}</small></div>
      <div className="stack">{g.languages.map((l) => (
        <div key={l} className="row lang-row">
          <label className="row grow"><input type="radio" name="language" checked={l === g.language} onChange={() => save({ language: l })} /><span className="stack"><b>{langName(l)}</b><small>{l}{!hasVoice(l) && tr(' · 這台裝置沒有這個語言的語音')}</small></span></label>
          {g.languages.length > 1 && <button className="icon-btn" aria-label={tr('移除 {0}', langName(l))} title={tr('移除 {0}', langName(l))} onClick={() => save({ languages: g.languages.filter((x) => x !== l) })}><Icon name="close" size={18} /></button>}
        </div>))}</div>
      <label className="field">{tr('追加語言')}<select value={other ? 'other' : ''} onChange={(e) => { setOther(e.target.value === 'other'); if (e.target.value && e.target.value !== 'other') add(e.target.value); }}>
        <option value="">{tr('選擇語言')}</option>{Object.entries(LANGUAGES).filter(([k]) => !g.languages.includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="other">{tr('其他（輸入語言代碼）')}</option></select></label>
      {other && <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { setSettings(await api('/settings/general', 'PUT', { languages: [...g.languages, code] })); setCode(''); setOther(false); }); }}><input autoFocus aria-label={tr('語言代碼')} placeholder={tr('例如 nl-NL（荷蘭文）、tr-TR（土耳其文）')} value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn primary" disabled={busy || !code.trim()}>{tr('追加')}</button></form>}
      <ErrorText>{error}</ErrorText>
      <small>{tr('移除語言不會刪除已有的筆記。')}</small>
    </section>
  );
}

const TASKS: [Task, string][] = [['explain', tr('解釋單字')], ['quiz', tr('測驗與短文')], ['correct', tr('造句批改')], ['chat', tr('口說對話')]];

function SecretInput({ id, label, masked, hint, onSaved }: { id: string; label: string; hint?: string; masked: string; onSaved: (s: Settings) => void }) {
  const [v, setV] = useState('');
  const { busy, error, run } = useAction();
  const put = (value: string) => run(async () => { onSaved(await api(`/settings/secrets/${id}`, 'PUT', { value })); setV(''); });
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (v.trim()) put(v); }}>
      <label className="field">{label}<span className="row"><input type="password" autoComplete="off" value={v} onChange={(e) => setV(e.target.value)} placeholder={masked || hint || tr('貼上金鑰')} /><button className="btn" disabled={busy || !v.trim()}>{tr('儲存')}</button></span></label>
      {masked && <span className="row between"><small>{tr('已設定 {0}', masked)}</small><button type="button" className="link" onClick={() => confirm(tr('確定移除這把金鑰？')) && put('')}>{tr('移除')}</button></span>}
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

export function AiSettings() {
  const { settings } = useShared();
  return settings.user.role === 'admin' ? <AiForm /> : <Page title={tr('AI 服務')} back="/settings" narrow><p>{tr('只有管理者可以使用')}</p></Page>;
}
function AiForm() {
  const { settings, setSettings } = useShared();
  const { ai, general, providers } = settings;
  const [sel, setSel] = useState<ProviderId>(ai.default);
  const [model, setModel] = useState(''), [url, setUrl] = useState(''), [username, setUsername] = useState(ai.username);
  const [test, setTest] = useState<{ ok: boolean; error?: string; model?: string; ms?: number }>();
  const { busy, error, run } = useAction();
  const p = providers.find((x) => x.id === sel)!;
  const hasUrl = sel === 'kotonoha' || sel === 'ollama' || sel === 'custom';
  useEffect(() => { setModel(ai.models[sel]); setUrl(hasUrl ? ai.baseUrls[sel] : ''); setTest(undefined); }, [sel]);
  const save = (b: object) => run(async () => setSettings(await api('/settings/ai', 'PUT', b)));
  const saveDetail = () => api<Settings>('/settings/ai', 'PUT', { models: { [sel]: model }, ...(hasUrl && { baseUrls: { [sel]: url } }), ...(sel === 'kotonoha' && { username }) }).then(setSettings);
  const options = providers.filter((x) => x.configured);
  const changed = model !== ai.models[sel] || (hasUrl && url !== ai.baseUrls[sel]) || (sel === 'kotonoha' && username !== ai.username);
  return (
    <Page title={tr('AI 服務')} back="/settings">
      <ErrorText>{error}</ErrorText>
      <div className="cols">
      <div className="card list" role="group" aria-label={tr('AI 服務')}>{providers.map((x) => (
        <button key={x.id} className="option" aria-pressed={x.id === sel} onClick={() => setSel(x.id)}><i className={x.configured ? 'dot ok' : 'dot'} />
          <span className="stack grow"><b>{PROVIDERS[x.id].name}</b><small>{PROVIDERS[x.id].sub}</small></span>{x.id === ai.default ? <span className="tag brand">{tr('預設')}</span> : <small>{x.configured ? tr('已設定') : tr('未設定')}</small>}</button>))}</div>
      <section className="card">
        <div className="row between"><h2>{PROVIDERS[sel].name}</h2>{sel === ai.default ? <span className="tag brand">{tr('目前預設')}</span> : <button className="btn tonal small" disabled={busy} onClick={() => save({ default: sel })}>{tr('設為預設')}</button>}</div>
        {hasUrl && <label className="field">{tr('API 網址')}<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={sel === 'ollama' ? 'http://127.0.0.1:11434' : 'https://example.com/v1'} /></label>}
        <label className="field">{tr('模型')}<input value={model} onChange={(e) => setModel(e.target.value)} placeholder={tr('模型名稱')} /></label>
        {sel === 'kotonoha' && <label className="field">{tr('帳號')}<input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} /></label>}
        {sel !== 'ollama' && <SecretInput key={sel} id={sel} label={sel === 'kotonoha' ? tr('密碼') : tr('API 金鑰')} hint={sel === 'kotonoha' ? tr('輸入密碼') : undefined} masked={p.key} onSaved={setSettings} />}
        {sel === 'kotonoha' && <small>{tr('和你其他專案的 GEMMA_USERNAME、GEMMA_PASSWORD 相同。密碼會加密後存在這台電腦的資料庫。')}</small>}
        {(sel === 'gemini' || sel === 'gemma') && <small>{tr('Gemma 和 Gemini 可以共用同一把 Google AI Studio 金鑰，填一次就好。')}</small>}
        <div className="actions"><button className="btn" disabled={busy || !changed} onClick={() => run(saveDetail)}>{sel === 'kotonoha' ? tr('儲存') : hasUrl ? tr('儲存模型與網址') : tr('儲存模型')}</button>
          <button className="btn" disabled={busy} onClick={() => run(async () => { setTest(undefined); if (changed) await saveDetail(); setTest(await api('/settings/ai/test', 'POST', { provider: sel })); })}>{busy ? tr('測試中…') : tr('測試連線')}</button></div>
        {test && (test.ok ? <p className="ok-text" role="status">{tr('連線成功 · {0} · {1} 秒', test.model, ((test.ms ?? 0) / 1000).toFixed(1))}</p> : <ErrorText>{serverText(test.error)}</ErrorText>)}
      </section>
      </div>
      <div className="cols">
      <section className="stack lg"><h2>{tr('依用途指定')}</h2>
      <div className="card list">{TASKS.map(([k, n]) => (
        <label key={k} className="row between">{n}<select className="inline-select" value={ai.tasks[k] ?? ''} onChange={(e) => save({ tasks: { [k]: e.target.value || null } })}><option value="">{tr('跟隨預設')}</option>{providers.filter((x) => x.configured || x.id === ai.tasks[k]).map((x) => <option key={x.id} value={x.id}>{PROVIDERS[x.id].name}</option>)}</select></label>))}
        <label className="row between"><span className="stack">{tr('失敗時改用備援')}<small>{tr('預設服務沒有回應時使用')}</small></span><select className="inline-select" value={ai.fallback ?? ''} onChange={(e) => save({ fallback: e.target.value || null })}><option value="">{tr('不使用')}</option>{options.map((x) => <option key={x.id} value={x.id}>{PROVIDERS[x.id].name}</option>)}</select></label></div></section>
      <section className="stack lg"><h2>{tr('語音服務')}</h2>
      <div className="card">
        <label className="row between"><span className="stack">{tr('語音辨識')}<small>{tr('發音、口說與 LINE 語音訊息使用')}</small></span><select className="inline-select" value={general.stt} onChange={(e) => run(async () => setSettings(await api('/settings/stt', 'PUT', { stt: e.target.value })))}><option value="browser">{tr('瀏覽器內建')}</option><option value="openai">{tr('OpenAI（需金鑰）')}</option></select></label>
        <small>{tr('標準發音使用瀏覽器內建語音。瀏覽器內建辨識免費，但不支援 LINE 語音訊息；部分瀏覽器會把錄音送到瀏覽器廠商的伺服器辨識。')}</small>
      </div></section></div>
    </Page>
  );
}

export function LineSettings() {
  const { settings, setSettings } = useShared();
  const { data, error, reload } = useLoad(() => api<{ secret: string; token: string; ready: boolean; botId: string; linked: number; webhookPath: string }>('/line'), []);
  const [code, setCode] = useState('');
  const [bot, setBot] = useState<{ ok: boolean; displayName?: string; basicId?: string; error?: string }>();
  const { busy, error: e2, run } = useAction();
  const g = settings.general, admin = settings.user.role === 'admin';
  const general = (p: object) => run(async () => setSettings(await api('/settings/general', 'PUT', p)));
  const onSaved = (s: Settings) => { setSettings(s); reload(); };
  return (
    <Page title={tr('LINE 連結')} back="/settings">
      <ErrorText>{error || e2}</ErrorText>
      {data && <div className="cols">
        {admin && <><section className="card"><h2>{tr('1. 填入 Messaging API 金鑰')}</h2><small>{tr('在 LINE Developers 的 Messaging API channel 裡可以找到。')}</small>
          <SecretInput id="line_secret" label="Channel secret" masked={data.secret} onSaved={onSaved} />
          <SecretInput id="line_token" label="Channel access token" masked={data.token} onSaved={onSaved} />
          <button className="btn" disabled={busy || !data.token} onClick={() => run(async () => setBot(await api('/line/test', 'POST', {})))}>{tr('測試連線')}</button>
          {bot && (bot.ok ? <p className="ok-text">{tr('已連上 {0}（{1}）', bot.displayName, bot.basicId)}</p> : <ErrorText>{serverText(bot.error)}</ErrorText>)}</section>
        <section className="card"><h2>{tr('2. 設定 Webhook')}</h2><p>{tr('LINE 需要公開的 HTTPS 網址。把下面的網址貼到 LINE Developers 的 Webhook URL，並開啟「Use webhook」。')}</p><p><code>{location.origin}{data.webhookPath}</code></p></section></>}
        <section className="card"><h2>{admin ? tr('3. 綁定你的 LINE 帳號') : tr('綁定你的 LINE 帳號')}</h2><p className="muted">{data.linked ? tr('已綁定 {0} 個帳號。', data.linked) : tr('只有綁定的帳號能存筆記。')}</p>
          {!data.ready && !admin && <p>{tr('管理者還沒有開啟 LINE 功能。')}</p>}
          {data.botId && <a className="btn" href={`https://line.me/R/ti/p/${encodeURIComponent(data.botId)}`} target="_blank" rel="noreferrer">{tr('加入 LINE 好友')}</a>}
          {code ? <><span>{tr('把這段文字傳給 bot（10 分鐘內有效）：')}</span><span className="code">{tr('綁定 {0}', code)}</span><button className="link" onClick={() => { setCode(''); reload(); }}>{tr('我傳好了')}</button></> : <button className="btn primary" disabled={busy || !data.ready} onClick={() => run(async () => setCode((await api('/line/code', 'POST', {})).code))}>{tr('產生綁定代碼')}</button>}
          {data.linked > 0 && <button className="btn danger" onClick={() => confirm(tr('確定解除所有 LINE 綁定？')) && run(async () => { await api('/line/users', 'DELETE'); reload(); })}>{tr('解除綁定')}</button>}</section>
        <section className="card"><div className="row between"><div className="stack"><h2>{tr('每日複習提醒')}</h2><small>{tr('有到期卡片時，LINE 會傳一題小測驗')}</small></div><Switch on={g.reminderEnabled} label={tr('每日複習提醒')} onChange={(reminderEnabled) => general({ reminderEnabled })} /></div>
          {g.reminderEnabled && <label className="field">{tr('時間')}<input type="time" defaultValue={g.reminderTime} onBlur={(e) => e.target.value && e.target.value !== g.reminderTime && general({ reminderTime: e.target.value })} /></label>}</section>
      </div>}
    </Page>
  );
}
