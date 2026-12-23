import { APP_NAME } from '../../brand.ts';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { one, query } from './db.ts';
import { generalSettings, getSecret } from './settings.ts';
import { runAs, uid, type User } from './context.ts';
import { createNote, getNote, pickTemplate, rate, type Note } from './notes.ts';
import { distractors } from './ai.ts';
import { transcribe } from './speech.ts';
import { env } from './env.ts';
import { HttpError } from './templates.ts';

const API = 'https://api.line.me/v2/bot';

export function validSignature(body: Buffer, signature: string | undefined, secret: string) {
  if (!secret || !signature) return false;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(signature, 'base64');
  return got.length === want.length && timingSafeEqual(got, want);
}

async function call(path: string, init: RequestInit = {}, base = API) {
  const token = await getSecret('line_token');
  if (!token) throw new HttpError(409, '尚未設定 LINE Channel access token');
  const res = await fetch(base + path, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new HttpError(502, `LINE 回應 ${res.status}：${(await res.text()).slice(0, 200)}`);
  return res;
}
export const botInfo = async () => (await call('/info')).json() as Promise<{ displayName: string; basicId: string }>;

const push = (to: string, messages: object[]) => call('/message/push', { method: 'POST', body: JSON.stringify({ to, messages }) });
/** AI 可能花超過 reply token 的有效時間，失效時改用 push。 */
async function reply(token: string, to: string, messages: object[]) {
  try { await call('/message/reply', { method: 'POST', body: JSON.stringify({ replyToken: token, messages }) }); }
  catch { await push(to, messages); }
}
const text = (t: string) => ({ type: 'text', text: t.slice(0, 4900) });

// ── 綁定：只有輸入網頁上一次性代碼的人能寫入該帳號的筆記 ──
export async function newLinkCode() {
  for (;;) {
    const code = String(randomInt(0, 100_000_000)).padStart(8, '0');
    // 代碼剛好和別人重複時換一組
    const ok = await one(`INSERT INTO line_codes (user_id, code, expires_at) VALUES ($1, $2, now() + interval '10 minutes')
      ON CONFLICT (user_id) DO UPDATE SET code = $2, expires_at = now() + interval '10 minutes' RETURNING code`, [uid(), code]).catch((e) => { if (e.code !== '23505') throw e; });
    if (ok) return code;
  }
}
let tries: { user: string; at: number }[] = [];
async function tryLink(userId: string, msg: string) {
  const code = msg.match(/^\s*(?:綁定|link|連携)\s*(\d{8})\s*$/i)?.[1];
  if (!code) return false;
  tries = tries.filter((t) => t.at > Date.now() - 10 * 60_000);
  if (tries.length >= 200 || tries.filter((t) => t.user === userId).length >= 5) return false;
  const hit = await one<{ user_id: number }>('DELETE FROM line_codes WHERE code = $1 AND expires_at > now() RETURNING user_id', [code]);
  if (!hit) { tries.push({ user: userId, at: Date.now() }); return false; }
  await query('INSERT INTO line_users (user_id, account_id) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET account_id = $2, linked_at = now()', [userId, hit.user_id]);
  return true;
}
const accountOf = (lineId: string) => one<User>('SELECT u.id, u.email, u.name, u.role, u.created_at FROM line_users l JOIN users u ON u.id = l.account_id WHERE l.user_id = $1 AND NOT u.disabled', [lineId]);

export function noteFlex(note: Note) {
  const d = note.data, ex = d.examples?.[0];
  const line = (t: string, extra = {}) => ({ type: 'text', text: t, wrap: true, size: 'sm', ...extra });
  const contents: object[] = [{ type: 'text', text: note.title, weight: 'bold', size: 'xl', wrap: true }];
  if (d.phonetic || d.pos) contents.push(line([d.phonetic, d.pos].filter(Boolean).join(' · '), { color: '#5B6178', size: 'xs' }));
  if (d.meaning) contents.push(line(d.meaning, { weight: 'bold' }));
  if (ex) contents.push(line([ex.text, ex.translation].filter(Boolean).join('\n'), { color: '#3D4260' }));
  return {
    type: 'flex', altText: `${note.title}：${d.meaning ?? '已存入筆記'}`.slice(0, 390),
    contents: {
      type: 'bubble', body: { type: 'box', layout: 'vertical', spacing: 'sm', contents },
      footer: { type: 'box', layout: 'vertical', backgroundColor: '#E3F5EA', contents: [line('✓ 已存入筆記並排進複習', { color: '#14532D', weight: 'bold', size: 'xs' })] },
    },
  };
}

const dueCount = async () => (await one<{ n: number }>('SELECT count(*)::int AS n FROM notes WHERE user_id = $1 AND due_at <= now()', [uid()]))!.n;

async function quizMessages(intro: string): Promise<object[] | null> {
  const note = await one<Note>(`SELECT * FROM notes WHERE user_id = $1 AND due_at <= now() AND coalesce(data->>'meaning','') <> '' ORDER BY random() LIMIT 1`, [uid()]);
  if (!note) return null;
  const answer = String(note.data.meaning);
  let wrong = (await query<{ m: string }>(
    `SELECT m FROM (SELECT DISTINCT data->>'meaning' AS m FROM notes WHERE user_id = $4 AND id <> $1 AND language = $2) x WHERE coalesce(m,'') <> '' AND m <> $3 ORDER BY random() LIMIT 2`,
    [note.id, note.language, answer, uid()])).map((x) => x.m);
  if (wrong.length < 2) wrong = await distractors(note.title, answer).catch(() => wrong);
  const options = [{ t: answer, ok: 1 }, ...wrong.map((t) => ({ t, ok: 0 }))].sort(() => Math.random() - 0.5);
  return [{
    type: 'text', text: `${intro}\n\n${note.title} 的意思是？`,
    quickReply: { items: options.map((o) => ({ type: 'action', action: {
      type: 'postback', label: o.t.length > 20 ? o.t.slice(0, 19) + '…' : o.t, displayText: o.t.slice(0, 300), data: `quiz:${note.id}:${o.ok}`,
    } })) },
  }];
}

export async function handleEvent(ev: any) {
  const userId: string | undefined = ev.source?.userId;
  // 群組訊息不處理，避免筆記被其他成員寫入
  if (!userId || ev.source.type !== 'user' || !ev.replyToken) return;
  if (ev.webhookEventId) {
    const fresh = await query('INSERT INTO line_events (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [ev.webhookEventId]);
    if (!fresh.length) return;
  }
  const say = (...m: object[]) => reply(ev.replyToken, userId, m);
  const account = await accountOf(userId);
  if (!account) {
    if (ev.type === 'message' && ev.message.type === 'text' && await tryLink(userId, ev.message.text)) return say(text('綁定成功！傳一個單字或句子給我，我會解釋並存成筆記。傳「複習」可以馬上來一題。'));
    if (ev.type === 'message' || ev.type === 'follow') return say(text(`這個帳號還沒綁定。請在 ${APP_NAME} 網頁打開「LINE 連結」，把畫面上的代碼傳給我，例如：綁定 12345678`));
    return;
  }
  return runAs(account, () => handleLinked(ev, say));
}

async function handleLinked(ev: any, say: (...m: object[]) => Promise<void>) {
  try {
    if (ev.type === 'postback') {
      const m = String(ev.postback.data).match(/^quiz:(\d+):([01])$/);
      if (!m) return;
      const note = await getNote(m[1]);
      // 舊題目可能被重複點選，只有到期的卡片才更新排程
      if (new Date(note.due_at) <= new Date()) await rate(note, m[2] === '1' ? 'good' : 'again', 'line_quiz');
      return say(text(`${m[2] === '1' ? '答對了！' : '再記一次：'}${note.title} = ${note.data.meaning}\n還有 ${await dueCount()} 張要複習，傳「複習」繼續。`));
    }
    if (ev.type !== 'message') return;
    let input: string;
    if (ev.message.type === 'text') input = ev.message.text.trim();
    else if (ev.message.type === 'audio') {
      const g = await generalSettings();
      if (g.stt === 'browser') return say(text('LINE 語音需要雲端語音辨識，目前還沒開啟，請先傳文字。'));
      const audio = await (await call(`/message/${ev.message.id}/content`, {}, 'https://api-data.line.me/v2/bot')).blob();
      input = await transcribe(g.stt, audio, 'voice.m4a', g.language);
      if (!input) return say(text('沒有聽清楚，請再錄一次。'));
    } else return say(text('請傳文字給我。'));

    if (/^(複習|测验|測驗|quiz)$/i.test(input)) return say(...((await quizMessages('來一題！')) ?? [text('目前沒有要複習的卡片，做得好！')]));
    const dup = await one<Note>('SELECT * FROM notes WHERE user_id = $2 AND lower(title) = lower($1) LIMIT 1', [input, uid()]);
    const note = dup ?? await createNote({ ...(await pickTemplate(input)), title: input, source: 'line', ai: true });
    return say(noteFlex(note));
  } catch (e: any) {
    console.error('LINE 事件處理失敗', e.message);
    return say(text(e instanceof HttpError ? e.message : '處理時發生錯誤，請稍後再試。'));
  }
}

/** 每分鐘檢查一次；每個帳號同一天只提醒一次。 */
export function startReminder() {
  const tick = async () => {
    if (!(await getSecret('line_token'))) return;
    const [date, time] = new Date().toLocaleString('sv-SE', { timeZone: env.timeZone }).split(' ');
    const accounts = await query<User>(`SELECT id, email, name, role, created_at FROM users u WHERE NOT disabled AND last_reminder IS DISTINCT FROM $1
      AND EXISTS (SELECT 1 FROM line_users WHERE account_id = u.id)`, [date]);
    for (const a of accounts) await runAs(a, async () => {
      const g = await generalSettings();
      if (!g.reminderEnabled || time.slice(0, 5) < g.reminderTime) return;
      await query('UPDATE users SET last_reminder = $2 WHERE id = $1', [uid(), date]);
      const n = await dueCount();
      const msgs = n ? await quizMessages(`今天還有 ${n} 張卡片要複習，先來一題：`) : null;
      if (msgs) for (const u of await query<{ user_id: string }>('SELECT user_id FROM line_users WHERE account_id = $1', [uid()])) await push(u.user_id, msgs);
    }).catch((e) => console.error('提醒失敗', e.message));
  };
  return setInterval(() => tick().catch((e) => console.error('提醒失敗', e.message)), 60_000);
}
