import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response, Router } from 'express';
import { insertTemplate, one, query, tx } from './db.ts';
import { env } from './env.ts';
import { me, runAs, uid, type User } from './context.ts';
import { siteSettings } from './settings.ts';
import { HttpError, defaultTemplates } from './templates.ts';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const hostname = (h = '') => h.replace(/:\d+$/, '').toLowerCase();
/** 只有直接從本機開啟才算本機；經過 tunnel 或反向代理的請求一律視為外部。 */
export const isLocal = (req: Request) => LOCAL.has(hostname(req.headers.host))
  && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'] && !req.headers.forwarded;

// ── 雜湊 ──
const derive = (password: string, salt: Buffer) => new Promise<Buffer>((ok, bad) =>
  scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (e, k) => (e ? bad(e) : ok(k))));
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}$${(await derive(password, salt)).toString('base64')}`;
}
const nobody = hashPassword(randomBytes(16).toString('hex'));
async function verify(password: string, stored: string) {
  const [salt, key] = stored.split('$').map((x) => Buffer.from(x, 'base64'));
  return timingSafeEqual(await derive(password, salt), key);
}
const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const token = () => randomBytes(32).toString('base64url');

// ── 次數限制（記憶體內，重新啟動會歸零） ──
const hits = new Map<string, number[]>();
/** 記一次並回傳是否還在限制內 */
function allow(key: string, max: number, minutes: number) {
  const list = (hits.get(key) ?? []).filter((t) => t > Date.now() - minutes * 60_000);
  const ok = list.length < max;
  if (ok) list.push(Date.now());
  hits.set(key, list);
  return ok;
}
setInterval(() => { for (const [k, v] of hits) if (v.at(-1)! < Date.now() - 3600_000) hits.delete(k); }, 600_000).unref();
const ipOf = (req: Request) => String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress);
const TOO_MANY = '嘗試太多次，請 15 分鐘後再試';

// ── 輸入檢查 ──
const emailOf = (v: unknown) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (s.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new HttpError(400, 'Email 格式不正確');
  return s;
};
const passwordOf = (v: unknown) => {
  const s = typeof v === 'string' ? v : '';
  if (s.length < 10 || s.length > 200) throw new HttpError(400, '密碼至少要 10 個字');
  return s;
};
const nameOf = (v: unknown) => String(v ?? '').trim().slice(0, 40);

// ── 工作階段 ──
const COOKIE = 'lexora_session', DAYS = 30;
const cookieOf = (req: Request) => req.headers.cookie?.match(/(?:^|;\s*)lexora_session=([\w-]+)/)?.[1] ?? '';
async function startSession(req: Request, res: Response, userId: number) {
  const t = token();
  await query('DELETE FROM sessions WHERE expires_at < now()');
  await query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))', [sha(t), userId, DAYS]);
  // Safari 不接受 http://localhost 的 secure cookie
  res.cookie(COOKIE, t, { httpOnly: true, sameSite: 'strict', secure: !isLocal(req), maxAge: DAYS * 86400_000, path: '/' });
}
const USER = 'u.id, u.email, u.name, u.role, u.created_at';
const currentUser = async (req: Request) => {
  const t = cookieOf(req);
  return t ? one<User>(`SELECT ${USER} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now() AND NOT u.disabled`, [sha(t)]) : undefined;
};

// ── API token ──
export const API_TOKEN_PREFIX = 'lxn_';
export const newApiToken = () => API_TOKEN_PREFIX + token();
export const hashApiToken = (t: string) => sha(t);
const BEARER = /^Bearer (lxn_[\w-]{43})$/;
/** API token 只能新增筆記，不能讀取、修改或管理其他東西 */
const tokenAllowed = (req: Request) => req.method === 'POST' && req.path === '/notes';
async function tokenUser(req: Request) {
  const t = BEARER.exec(req.headers.authorization ?? '')?.[1];
  if (!t) return undefined;
  const hash = sha(t);
  const user = await one<User>(`SELECT ${USER} FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND NOT u.disabled`, [hash]);
  if (user) await query('UPDATE api_tokens SET last_used_at = now() WHERE token_hash = $1', [hash]);
  return user;
}

/** 沒登入就擋下；登入後的處理都在該使用者的身分下執行 */
export async function guard(req: Request, res: Response, next: NextFunction) {
  const viaToken = (req.headers.authorization ?? '').startsWith(`Bearer ${API_TOKEN_PREFIX}`);
  const user = viaToken ? await tokenUser(req) : await currentUser(req);
  if (!user) {
    if (viaToken && !allow(`token:${ipOf(req)}`, 30, 15)) throw new HttpError(429, TOO_MANY);
    return void res.status(401).json({ error: '請先登入', login: !viaToken });
  }
  if (viaToken && !tokenAllowed(req)) throw new HttpError(403, '這組 API token 只能用來新增筆記');
  if (!allow(`user:${user.id}`, 300, 1)) throw new HttpError(429, '操作太頻繁，請稍後再試');
  res.locals.user = user;
  runAs(user, next);
}
/** 上傳檔案的解析會離開原本的執行脈絡，需要重新套用身分 */
export const resume = (_req: Request, res: Response, next: NextFunction) => { runAs(res.locals.user, next); };
export function adminOnly(_req: Request, _res: Response, next: NextFunction) {
  if (me().role !== 'admin') throw new HttpError(403, '只有管理者可以使用');
  next();
}

const hasUsers = async () => !!(await one('SELECT 1 FROM users LIMIT 1'));

export function publicRoutes(api: Router) {
  api.get('/session', async (req, res) => {
    const user = await currentUser(req);
    const setup = !user && !(await hasUsers());
    res.json({ user: user ?? null, setup, needsKey: setup && !isLocal(req), registration: (await siteSettings()).registration });
  });

  // 第一個帳號是管理者，並接收原本單人使用時的資料
  api.post('/setup', async (req, res) => {
    if (await hasUsers()) throw new HttpError(409, '管理者帳號已經建立，請直接登入');
    if (!isLocal(req)) {
      if (!allow(`setup:${ipOf(req)}`, 10, 15)) throw new HttpError(429, TOO_MANY);
      const key = String(req.body?.key ?? '');
      if (!env.appPassword || !timingSafeEqual(createHash('sha256').update(key).digest(), createHash('sha256').update(env.appPassword).digest())) throw new HttpError(401, '目前的登入密碼不正確');
    }
    const email = emailOf(req.body?.email), hash = await hashPassword(passwordOf(req.body?.password));
    const id = await tx(async (q) => {
      await q('LOCK TABLE users IN EXCLUSIVE MODE');
      if ((await q('SELECT 1 FROM users LIMIT 1')).length) throw new HttpError(409, '管理者帳號已經建立，請直接登入');
      const [old] = await q(`SELECT value FROM settings WHERE key = 'general'`);
      const { displayName, stt, ...general } = old?.value ?? {};
      const [u] = await q(`INSERT INTO users (email, name, password_hash, role, settings) VALUES ($1, $2, $3, 'admin', $4) RETURNING id`, [email, nameOf(req.body?.name) || displayName || '', hash, JSON.stringify(general)]);
      for (const t of ['templates', 'notes', 'practice_log', 'speaking_sessions']) await q(`UPDATE ${t} SET user_id = $1 WHERE user_id IS NULL`, [u.id]);
      await q('UPDATE line_users SET account_id = $1 WHERE account_id IS NULL', [u.id]);
      if (stt) await q(`INSERT INTO settings (key, value) VALUES ('stt', $1) ON CONFLICT DO NOTHING`, [JSON.stringify(stt)]);
      if (!(await q('SELECT 1 FROM templates WHERE user_id = $1 LIMIT 1', [u.id])).length) for (const t of defaultTemplates) await insertTemplate(t, u.id, q);
      for (const [t, c] of [['templates', 'user_id'], ['notes', 'user_id'], ['practice_log', 'user_id'], ['speaking_sessions', 'user_id'], ['line_users', 'account_id']]) await q(`ALTER TABLE ${t} ALTER COLUMN ${c} SET NOT NULL`);
      return u.id as number;
    });
    await startSession(req, res, id);
    res.status(201).json({ ok: true });
  });

  api.post('/login', async (req, res) => {
    const ip = `login:${ipOf(req)}`, email = String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254), account = `login:${email}`;
    if (!allow(ip, 10, 15) || !allow(account, 30, 15)) throw new HttpError(429, TOO_MANY);
    const u = await one<{ id: number; password_hash: string; disabled: boolean }>('SELECT id, password_hash, disabled FROM users WHERE lower(email) = $1', [email]);
    // 帳號不存在時也做一次雜湊，讓回應時間一樣
    const ok = await verify(String(req.body?.password ?? '').slice(0, 200), u?.password_hash ?? await nobody);
    if (!u || !ok) throw new HttpError(401, 'Email 或密碼不正確');
    if (u.disabled) throw new HttpError(403, '這個帳號已停用，請聯絡管理者');
    hits.delete(ip); hits.delete(account);
    await startSession(req, res, u.id);
    res.json({ ok: true });
  });

  api.post('/register', async (req, res) => {
    const { registration } = await siteSettings();
    if (registration === 'closed') throw new HttpError(403, '目前不開放註冊');
    if (!(await hasUsers())) throw new HttpError(409, '請先建立管理者帳號');
    if (!allow(`register:${ipOf(req)}`, 10, 60)) throw new HttpError(429, TOO_MANY);
    const code = String(req.body?.invite ?? '').trim();
    const invited = () => one('SELECT 1 FROM invites WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()', [sha(code)]);
    // 先確認邀請碼，沒有邀請的人查不出哪些 Email 已註冊
    if (registration === 'invite' && !(await invited())) throw new HttpError(403, '邀請碼無效、已使用或已過期');
    const email = emailOf(req.body?.email), name = nameOf(req.body?.name), hash = await hashPassword(passwordOf(req.body?.password));
    const id = await tx(async (q) => {
      const [u] = await q(`INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) ON CONFLICT (lower(email)) DO NOTHING RETURNING id`, [email, name, hash]);
      if (!u) throw new HttpError(409, '這個 Email 已經註冊過，請直接登入');
      // 同一組邀請碼同時送出兩次，也只有一個會成功
      if (registration === 'invite' && !(await q('UPDATE invites SET used_by = $2, used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING id', [sha(code), u.id])).length) throw new HttpError(403, '邀請碼無效、已使用或已過期');
      for (const t of defaultTemplates) await insertTemplate(t, u.id, q);
      return u.id as number;
    });
    await startSession(req, res, id);
    res.status(201).json({ ok: true });
  });

  api.post('/reset', async (req, res) => {
    if (!allow(`reset:${ipOf(req)}`, 10, 15)) throw new HttpError(429, TOO_MANY);
    const hash = await hashPassword(passwordOf(req.body?.password));
    const id = await tx(async (q) => {
      const [r] = await q('DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > now() RETURNING user_id', [sha(String(req.body?.token ?? ''))]);
      if (!r) throw new HttpError(403, '重設連結無效或已過期，請再向管理者要一次');
      await q('UPDATE users SET password_hash = $2 WHERE id = $1', [r.user_id, hash]);
      await q('DELETE FROM sessions WHERE user_id = $1', [r.user_id]);
      return r.user_id as number;
    });
    await startSession(req, res, id);
    res.json({ ok: true });
  });

  api.post('/logout', async (req, res) => {
    await query('DELETE FROM sessions WHERE token_hash = $1', [sha(cookieOf(req))]);
    res.clearCookie(COOKIE, { path: '/' });
    res.status(204).end();
  });
}

/** 刪除帳號與全部個人資料；順序要先筆記再範本 */
export const deleteUser = (id: number) => tx(async (q) => {
  for (const t of ['practice_log', 'speaking_sessions', 'notes', 'templates']) await q(`DELETE FROM ${t} WHERE user_id = $1`, [id]);
  await q('DELETE FROM line_users WHERE account_id = $1', [id]);
  await q('DELETE FROM users WHERE id = $1', [id]);
});

async function confirmPassword(v: unknown) {
  if (!allow(`confirm:${uid()}`, 10, 15)) throw new HttpError(429, TOO_MANY);
  const { password_hash } = (await one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [uid()]))!;
  if (!(await verify(String(v ?? '').slice(0, 200), password_hash))) throw new HttpError(403, '目前的密碼不正確');
}

export function accountRoutes(api: Router) {
  // 換密碼後，其他裝置都要重新登入
  api.put('/account/password', async (req, res) => {
    const next = passwordOf(req.body?.password);
    await confirmPassword(req.body?.current);
    await query('UPDATE users SET password_hash = $2 WHERE id = $1', [uid(), await hashPassword(next)]);
    await query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [uid(), sha(cookieOf(req))]);
    await query('DELETE FROM password_resets WHERE user_id = $1', [uid()]);
    res.status(204).end();
  });
  api.post('/account/logout-others', async (req, res) => {
    await query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [uid(), sha(cookieOf(req))]);
    res.status(204).end();
  });
  api.post('/account/delete', async (req, res) => {
    if (me().role === 'admin') throw new HttpError(409, '管理者帳號不能刪除');
    await confirmPassword(req.body?.current);
    await deleteUser(uid());
    res.clearCookie(COOKIE, { path: '/' });
    res.status(204).end();
  });
}

export function adminRoutes(api: Router) {
  const view = async () => ({
    site: await siteSettings(),
    users: await query(`SELECT ${USER}, u.disabled, (SELECT count(*)::int FROM notes WHERE user_id = u.id) AS notes,
      coalesce((SELECT n FROM ai_usage WHERE user_id = u.id AND day = $1), 0) AS ai_today, (SELECT max(created_at) FROM practice_log WHERE user_id = u.id) AS last_active
      FROM users u ORDER BY u.id`, [new Date().toLocaleDateString('sv-SE', { timeZone: env.timeZone })]),
    invites: await query('SELECT id, expires_at, created_at FROM invites WHERE used_at IS NULL AND expires_at > now() ORDER BY id DESC'),
  });
  const target = async (v: unknown) => {
    const u = await one<User>(`SELECT ${USER} FROM users u WHERE u.id = $1`, [Number(v) || 0]);
    if (!u) throw new HttpError(404, '找不到這個使用者');
    return u;
  };
  const notAdmin = (u: User) => { if (u.role === 'admin') throw new HttpError(409, '不能對管理者帳號做這個動作'); return u; };

  api.get('/admin', adminOnly, async (_q, res) => { res.json(await view()); });
  api.put('/admin/site', adminOnly, async (req, res) => {
    const s = await siteSettings(), b = req.body ?? {};
    if (b.registration !== undefined) { if (!['closed', 'invite', 'open'].includes(b.registration)) throw new HttpError(400, '註冊方式不正確'); s.registration = b.registration; }
    if (b.dailyAiLimit !== undefined) { const n = Number(b.dailyAiLimit); if (!Number.isInteger(n) || n < 0 || n > 100_000) throw new HttpError(400, '次數要是 0 以上的整數'); s.dailyAiLimit = n; }
    await query(`INSERT INTO settings (key, value) VALUES ('site', $1) ON CONFLICT (key) DO UPDATE SET value = $1`, [JSON.stringify(s)]);
    res.json(await view());
  });
  // 邀請碼與重設連結只在建立時顯示一次，資料庫只留雜湊
  api.post('/admin/invites', adminOnly, async (_q, res) => {
    const code = randomBytes(12).toString('base64url');
    await query(`INSERT INTO invites (code_hash, expires_at) VALUES ($1, now() + interval '7 days')`, [sha(code)]);
    res.status(201).json({ code, ...(await view()) });
  });
  api.delete('/admin/invites/:id', adminOnly, async (req, res) => { await query('DELETE FROM invites WHERE id = $1 AND used_at IS NULL', [Number(req.params.id) || 0]); res.json(await view()); });
  api.put('/admin/users/:id', adminOnly, async (req, res) => {
    const u = notAdmin(await target(req.params.id));
    await query('UPDATE users SET disabled = $2 WHERE id = $1', [u.id, !!req.body?.disabled]);
    if (req.body?.disabled) await query('DELETE FROM sessions WHERE user_id = $1', [u.id]);
    res.json(await view());
  });
  api.post('/admin/users/:id/reset', adminOnly, async (req, res) => {
    const u = await target(req.params.id), t = token();
    await query('DELETE FROM password_resets WHERE user_id = $1 OR expires_at < now()', [u.id]);
    await query(`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '24 hours')`, [sha(t), u.id]);
    res.status(201).json({ token: t });
  });
  api.delete('/admin/users/:id', adminOnly, async (req, res) => { await deleteUser(notAdmin(await target(req.params.id)).id); res.json(await view()); });
}
