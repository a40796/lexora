// 使用獨立的 language_notes_test 資料庫，不會碰到正式資料
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://localhost:5432/language_notes_test';
process.env.APP_SECRET = 'test-secret';
process.env.APP_PASSWORD = 'correct horse';
for (const k of ['GEMMA_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'LINE_CHANNEL_SECRET', 'LINE_CHANNEL_ACCESS_TOKEN']) process.env[k] = '';

let base = '', server: http.Server, ai: http.Server, db: typeof import('../src/db.ts');
const lineCalls: { url: string; body: any }[] = [];
const googleCalls: { url: string; key: string; body: any }[] = [];
let aiReply = (_b: any) => '{}';
const realFetch = globalThis.fetch;

let owner = '';
const as = (cookie: string) => async (method: string, path: string, body?: unknown) => {
  const r = await realFetch(base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '', body: t && r.headers.get('content-type')?.includes('json') ? JSON.parse(t) : t };
};
const api = (method: string, path: string, body?: unknown) => as(owner)(method, path, body);
const PW = 'long enough pw';
/** fetch 不能改 Host，所以用 http 模組模擬外部請求 */
const external = (path: string, opts: { method?: string; headers?: any; body?: string } = {}) => new Promise<{ status: number; headers: any }>((ok, bad) => {
  const u = new URL(base + path);
  const r = http.request({ host: '127.0.0.1', port: u.port, path, method: opts.method ?? 'GET', headers: { host: 'notes.example.com', 'content-type': 'application/json', ...opts.headers } }, (res) => { res.resume(); res.on('end', () => ok({ status: res.statusCode!, headers: res.headers })); });
  r.on('error', bad); r.end(opts.body);
});

const kotonohaCalls: { path: string; auth?: string; body: any }[] = [];
let kotonohaExpired = false, streamText = '', streamEnd = 'event: done\ndata: {}\n\n';
/** 切成很碎的位元組，連中文字都會被切開 */
const kotonohaStream = () => new Response(new ReadableStream({ start(c) {
  const bytes = new TextEncoder().encode([...streamText].map((d) => `data: ${JSON.stringify({ delta: d })}\n\n`).join('') + streamEnd);
  for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
  c.close();
} }), { headers: { 'content-type': 'text/event-stream' } });
const events = async (path: string, body: object) => {
  const r = await realFetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream', cookie: owner }, body: JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, list: r.headers.get('content-type')?.includes('event-stream') ? text.trim().split('\n\n').map((e) => JSON.parse(e.slice(6))) : [JSON.parse(text)] };
};

before(async () => {
  const admin = new pg.Client('postgres://localhost:5432/postgres');
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS language_notes_test');
  await admin.query('CREATE DATABASE language_notes_test');
  await admin.end();
  db = await import('../src/db.ts');
  await db.migrate();
  await db.migrate();
  ai = http.createServer((req, res) => {
    let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => {
      if (req.headers.authorization !== 'Bearer sk-custom-1234567890') { res.statusCode = 401; return res.end('{"error":{"message":"bad key"}}'); }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: aiReply(JSON.parse(s)) } }] }));
    });
  }).listen(0, '127.0.0.1');
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).startsWith('https://api.line.me')) { lineCalls.push({ url: String(url), body: JSON.parse(init.body) }); return new Response('{}'); }
    if (String(url).startsWith('https://generativelanguage.googleapis.com')) { googleCalls.push({ url: String(url), key: init.headers['x-goog-api-key'], body: JSON.parse(init.body) }); return Response.json({ candidates: [{ content: { parts: [{ thought: true, text: '想…' }, { text: 'OK' }] } }] }); }
    if (String(url).startsWith('https://ai.kansoapp.org')) {
      const b = JSON.parse(init.body); kotonohaCalls.push({ path: new URL(url).pathname, auth: init.headers.authorization, body: b });
      if (url.endsWith('/api/login')) return b.password === 'pw-123456789012' ? Response.json({ token: `t${kotonohaCalls.length}`, expires_at: new Date(Date.now() + 3600_000).toISOString() }) : Response.json({ error: { code: 'x', message: '帳密錯誤' } }, { status: 401 });
      return kotonohaExpired && !(kotonohaExpired = false) ? Response.json({ error: { message: 'expired' } }, { status: 401 }) : b.stream ? kotonohaStream() : Response.json({ reply: b.format ? streamText : 'OK' });
    }
    if (String(url).startsWith('https://')) throw new Error('測試不應連到外部：' + url);
    return realFetch(url, init);
  }) as typeof fetch;
  const { createApp } = await import('../src/app.ts');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { server.close(); ai.close(); await db.pool.end(); });

let noteId = 0;

test('第一個帳號是管理者，並接收單人使用時的資料；從外部建立要原本的密碼', async () => {
  // 模擬升級前的資料：沒有擁有者
  const t = await db.one(`INSERT INTO templates (name, fields) VALUES ('舊範本', '[{"key":"title","name":"單字","type":"text","ai":false,"title":true}]') RETURNING id`);
  await db.query(`INSERT INTO notes (template_id, title, language) VALUES ($1, '舊筆記', 'en-US')`, [t!.id]);
  await db.query(`INSERT INTO line_users (user_id) VALUES ('Uold')`);
  await db.query(`INSERT INTO settings (key, value) VALUES ('general', '{"displayName":"Al","language":"ja-JP","stt":"browser"}')`);
  const guest = as('');
  assert.equal((await guest('GET', '/api/notes')).status, 401);
  assert.deepEqual((await guest('GET', '/api/session')).body, { user: null, setup: true, needsKey: false, registration: 'invite' });
  assert.equal((await guest('POST', '/api/register', { email: 'x@example.com', password: PW })).status, 409);
  const body = { email: 'Owner@Example.com', password: PW };
  const tunnel = { headers: { 'cf-connecting-ip': '9.9.9.9' }, method: 'POST' };
  assert.equal((await external('/api/setup', { ...tunnel, body: JSON.stringify({ ...body, key: 'no' }) })).status, 401);
  assert.equal((await guest('POST', '/api/setup', { ...body, password: 'short' })).status, 400);
  // 同時送出兩次也只會有一個管理者
  const both = await Promise.all([external('/api/setup', { ...tunnel, body: JSON.stringify({ ...body, key: 'correct horse' }) }), external('/api/setup', { ...tunnel, body: JSON.stringify({ email: 'b@example.com', password: PW, key: 'correct horse' }) })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  owner = both.find((r) => r.status === 201)!.headers['set-cookie'][0].split(';')[0];
  assert.match(both.find((r) => r.status === 201)!.headers['set-cookie'][0], /HttpOnly; Secure; SameSite=Strict/);
  const s = (await api('GET', '/api/settings')).body;
  assert.equal(s.user.role, 'admin');
  assert.equal(s.general.displayName, 'Al');
  assert.equal(s.general.language, 'ja-JP');
  assert.equal((await api('GET', '/api/notes')).body.items[0].title, '舊筆記');
  assert.equal((await db.one(`SELECT count(*)::int AS n FROM line_users WHERE account_id IS NOT NULL`))!.n, 1);
  assert.equal((await guest('POST', '/api/setup', body)).status, 409);
  await db.migrate();
  // 後面的測試從預設狀態開始
  await db.query('DELETE FROM notes'); await db.query('DELETE FROM templates'); await db.query('DELETE FROM line_users'); await db.query(`UPDATE users SET settings = '{}'`);
  const { defaultTemplates } = await import('../src/templates.ts');
  for (const d of defaultTemplates) await db.insertTemplate(d, s.user.id);
});


test('未設定 AI 時給出清楚的錯誤，但仍可手動存筆記', async () => {
  const r = await api('POST', '/api/notes', { title: 'resilient', ai: true });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /尚未設定/);
  const m = await api('POST', '/api/notes', { title: 'resilient', data: { meaning: '有韌性的', hacker: 'x' } });
  assert.equal(m.status, 201);
  assert.deepEqual(m.body.data, { meaning: '有韌性的' });
  noteId = m.body.id;
});

test('金鑰加密儲存，只回傳末四碼；切換服務後由新服務產生筆記', async () => {
  const s = await api('PUT', '/api/settings/secrets/custom', { value: 'sk-custom-1234567890' });
  assert.equal(s.body.providers.find((p: any) => p.id === 'custom').key, '••••••••7890');
  assert.ok(!JSON.stringify(s.body).includes('sk-custom'));
  const row = await db.one("SELECT value::text AS v FROM settings WHERE key='secret:custom'");
  assert.ok(!row!.v.includes('sk-custom'));
  await api('PUT', '/api/settings/ai', { default: 'custom', models: { custom: 'fake-1' }, baseUrls: { custom: `http://127.0.0.1:${(ai.address() as AddressInfo).port}/v1/` } });
  aiReply = () => '```json\n{"meaning":"一絲不苟的","phonetic":"/məˈtɪkjələs/","examples":[{"text":"She keeps meticulous records.","translation":"她記得很細。"}],"mynote":"不該寫入"}\n```';
  const n = await api('POST', '/api/notes', { title: 'meticulous', ai: true, data: { meaning: '我自己的解釋' } });
  assert.equal(n.status, 201);
  assert.equal(n.body.ai_provider, 'custom');
  assert.equal(n.body.data.meaning, '我自己的解釋');
  assert.equal(n.body.data.examples[0].translation, '她記得很細。');
  assert.equal(n.body.data.mynote, undefined);
});

test('預設服務失敗時改用備援', async () => {
  await api('PUT', '/api/settings/ai', { default: 'gemma', fallback: 'custom' });
  const n = await api('POST', `/api/notes/${noteId}/regenerate`, {});
  assert.equal(n.status, 200);
  assert.equal(n.body.ai_provider, 'custom');
  await api('PUT', '/api/settings/ai', { default: 'custom', fallback: null });
});

test('Gemini 可沿用 Gemma 的 Google 金鑰', async () => {
  const s = await api('PUT', '/api/settings/secrets/gemma', { value: 'google-key-123456' });
  assert.ok(s.body.providers.find((p: any) => p.id === 'gemini').configured);
  const r = await api('POST', '/api/settings/ai/test', { provider: 'gemini' });
  assert.equal(r.body.ok, true);
  assert.match(googleCalls.at(-1)!.url, /models\/gemini-3\.8-flash:generateContent$/);
  assert.equal(googleCalls.at(-1)!.key, 'google-key-123456');
  assert.ok(googleCalls.at(-1)!.body.systemInstruction);
  await api('POST', '/api/settings/ai/test', { provider: 'gemma' });
  assert.equal(googleCalls.at(-1)!.body.systemInstruction, undefined);
  await api('PUT', '/api/settings/secrets/gemma', { value: '' });
});

test('自架 Gemma：帳密換 token，沿用 token，過期時重新登入', async () => {
  const check = async () => (await api('POST', '/api/settings/ai/test', { provider: 'kotonoha' })).body;
  await api('PUT', '/api/settings/ai', { username: 'albert' });
  await api('PUT', '/api/settings/secrets/kotonoha', { value: 'wrong' });
  const bad = await check();
  assert.equal(bad.ok, false);
  assert.match(bad.error, /帳密錯誤/);
  assert.equal(kotonohaCalls.length, 1);
  const s = (await api('PUT', '/api/settings/secrets/kotonoha', { value: 'pw-123456789012' })).body;
  assert.equal(s.providers.find((p: any) => p.id === 'kotonoha').key, '••••••••');
  kotonohaCalls.length = 0;
  assert.equal((await check()).ok, true);
  assert.equal((await check()).ok, true);
  kotonohaExpired = true;
  assert.equal((await check()).ok, true);
  assert.deepEqual(kotonohaCalls.map((c) => c.path), ['/api/login', '/api/chat', '/api/chat', '/api/chat', '/api/login', '/api/chat']);
  assert.equal(kotonohaCalls[1].auth, 'Bearer t1');
  assert.equal(kotonohaCalls[1].body.web_search, false);
  await api('PUT', '/api/settings/secrets/kotonoha', { value: '' });
});

test('搜尋、CSV 與公式跳脫', async () => {
  await api('POST', '/api/notes', { title: '=1+1', data: { meaning: '100% 會' } });
  assert.equal((await api('GET', '/api/notes?q=' + encodeURIComponent('100%'))).body.total, 1);
  assert.equal((await api('GET', '/api/notes?q=RESIL')).body.total, 1);
  assert.match((await api('GET', '/api/notes.csv')).body, /"'=1\+1"/);
});

test('自訂範本；使用中的範本不能刪除', async () => {
  const [t] = (await api('GET', '/api/templates')).body;
  const r = await api('PUT', `/api/templates/${t.id}`, { ...t, fields: [...t.fields, { key: 'c_mood', name: '語氣', type: 'text', ai: true }] });
  assert.equal(r.status, 200);
  assert.equal((await api('PUT', `/api/notes/${noteId}`, { data: { c_mood: '正面' } })).body.data.c_mood, '正面');
  assert.equal((await api('DELETE', `/api/templates/${t.id}`)).status, 409);
});

test('複習會更新排程與統計', async () => {
  const before = (await api('GET', '/api/review')).body.length;
  const r = await api('POST', `/api/review/${noteId}`, { rating: 'good' });
  assert.equal(r.body.reps, 1);
  assert.equal((await api('GET', '/api/review')).body.length, before - 1);
  for (const range of ['week', 'all', '']) {
    const s = (await api('GET', `/api/stats?range=${range}`)).body;
    assert.equal(s.streak, 1);
    assert.equal(s.totals.done_today, 1);
    assert.equal(s.growth.at(-1).total, s.totals.notes);
  }
});

test('口說對話會保留歷史並給建議', async () => {
  aiReply = () => '{"reply":"For here or to go?","better":null,"why":null,"hint":"說要外帶"}';
  const s = (await api('POST', '/api/speaking', { scenario: '咖啡店點餐' })).body;
  let sent: any;
  aiReply = (b) => { sent = b; return '{"reply":"Got it.","better":"Could I get it to go?","why":"比較有禮貌","hint":null}'; };
  const t = (await api('POST', `/api/speaking/${s.id}/turns`, { text: 'to go' })).body;
  assert.equal(t.messages.length, 3);
  assert.equal(t.messages[1].better, 'Could I get it to go?');
  assert.deepEqual(sent.messages.map((m: any) => m.role), ['system', 'user', 'assistant', 'user']);
});

test('追加、移除學習語言；新增筆記時依文字選語言與範本', async () => {
  const g = (await api('GET', '/api/settings')).body.general;
  assert.deepEqual(g.languages, ['en-US', 'ja-JP', 'zh-TW']);
  const put = (b: any) => api('PUT', '/api/settings/general', b);
  assert.deepEqual((await put({ languages: [...g.languages, 'ko-kr', 'ko-KR'] })).body.general.languages, [...g.languages, 'ko-KR']);
  assert.equal((await put({ languages: [...g.languages, '韓文'] })).status, 400);
  assert.equal((await put({ languages: [] })).status, 400);
  const templates = (await api('GET', '/api/templates')).body;
  const ids: number[] = [];
  for (const [title, language, template] of [['안녕', 'ko-KR', '通用單字'], ['先輩だ', 'ja-JP', '日文漢字'], ['candid', 'en-US', '英文單字']]) {
    const n = (await api('POST', '/api/notes', { title })).body;
    ids.push(n.id);
    assert.equal(n.language, language);
    assert.equal(templates.find((t: any) => t.id === n.template_id).name, template);
  }
  // 沒有可用的單字範本時會補上通用範本
  const generic = templates.find((t: any) => t.name === '通用單字').id;
  await api('DELETE', `/api/notes/${ids[0]}`);
  await api('DELETE', `/api/templates/${generic}`);
  await put({ language: 'ko-KR' });
  assert.ok((await api('GET', '/api/templates')).body.some((t: any) => t.name === '通用單字'));
  assert.equal((await put({ languages: g.languages })).body.general.language, 'en-US');
  for (const id of ids.slice(1)) await api('DELETE', `/api/notes/${id}`);
});

test('外部請求：沒登入擋下、HTTP 轉 HTTPS、其他網站不能代送', async () => {
  assert.equal((await external('/api/notes')).status, 401);
  assert.equal((await external('/api/notes', { headers: { host: 'localhost', 'cf-connecting-ip': '1.2.3.4' } })).status, 401);
  const plain = await external('/notes?x=1', { headers: { 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-proto': 'http' } });
  assert.equal(plain.status, 308);
  assert.equal(plain.headers.location, 'https://notes.example.com/notes?x=1');
  assert.equal((await external('/api/notes', { headers: { cookie: owner } })).status, 200);
  assert.equal((await external('/api/notes', { headers: { cookie: owner + 'x' } })).status, 401);
  for (const site of ['cross-site', 'same-site']) assert.equal((await external('/api/admin/invites', { method: 'POST', headers: { cookie: owner, 'sec-fetch-site': site } })).status, 403);
});

test('LINE：驗章、綁定、存筆記、去重、測驗', async () => {
  await api('PUT', '/api/settings/secrets/line_secret', { value: 'line-secret' });
  await api('PUT', '/api/settings/secrets/line_token', { value: 'line-token' });
  let seq = 0, who = 'U1';
  const send = async (event: any, sig?: string, id = `ev${++seq}`) => {
    const body = JSON.stringify({ events: [{ replyToken: 'r', source: { type: 'user', userId: who }, webhookEventId: id, ...event }] });
    const n = lineCalls.length;
    const r = await external('/api/line/webhook', { method: 'POST', body, headers: { 'x-line-signature': sig ?? createHmac('sha256', 'line-secret').update(body).digest('base64') } });
    for (let i = 0; i < 40 && lineCalls.length === n; i++) await new Promise((ok) => setTimeout(ok, 25));
    return { status: r.status, msg: lineCalls.length > n ? lineCalls.at(-1)!.body.messages[0] : null };
  };
  const say = (t: string) => ({ type: 'message', message: { type: 'text', text: t } });
  const count = async () => (await api('GET', '/api/notes')).body.total;

  assert.equal((await send(say('hi'), 'bad')).status, 401);
  const n0 = await count();
  assert.match((await send(say('commute'))).msg.text, /還沒綁定/);
  assert.equal(await count(), n0);
  const { code } = (await api('POST', '/api/line/code')).body;
  assert.match((await send(say(`綁定 ${code}`))).msg.text, /綁定成功/);

  aiReply = () => '{"meaning":"通勤"}';
  const saved = await send(say('commute'), undefined, 'same');
  assert.equal(saved.msg.type, 'flex');
  assert.equal((await send(say('commute'), undefined, 'same')).msg, null);
  await send(say('Commute'));
  assert.equal(await count(), n0 + 1);
  assert.equal((await api('GET', '/api/notes?source=line')).body.total, 1);

  const quiz = await send(say('複習'));
  assert.ok(quiz.msg.quickReply.items.length >= 2);
  const data = quiz.msg.quickReply.items.map((i: any) => i.action.data).find((d: string) => d.endsWith(':1'));
  const due = (await api('GET', '/api/review')).body.length;
  assert.match((await send({ type: 'postback', postback: { data } })).msg.text, /答對了/);
  assert.equal((await api('GET', '/api/review')).body.length, due - 1);

  // 另一個人綁定後，只會碰到自己的筆記
  const guest = await join('line@example.com');
  who = 'U2';
  await send(say(`綁定 ${(await guest('POST', '/api/line/code')).body.code}`));
  const mine = await count();
  await send(say('commute'));
  assert.equal((await guest('GET', '/api/notes')).body.total, 1);
  assert.equal(await count(), mine);
  // 用別人的筆記編號偽造測驗回答
  assert.match((await send({ type: 'postback', postback: { data } })).msg.text, /找不到/);
  assert.equal((await guest('GET', '/api/line')).body.linked, 1);
  await guest('DELETE', '/api/line/users');
  assert.equal((await api('GET', '/api/line')).body.linked, 1);
});

const invite = async () => (await api('POST', '/api/admin/invites')).body.code as string;
async function join(email: string) {
  const r = await as('')('POST', '/api/register', { email, password: PW, invite: await invite() });
  assert.equal(r.status, 201);
  return as(r.cookie);
}
/** 註冊與登入限制以 IP 計算，測試時從不同 IP 送出 */
const from = (ip: string, path: string, body: object) => external(path, { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify(body) });

test('邀請制：沒有邀請、重複使用、撤銷、過期都不能註冊', async () => {
  const code = await invite();
  assert.ok(!JSON.stringify(await db.query('SELECT * FROM invites')).includes(code));
  const reg = (ip: string, email: string, inv = code) => from(ip, '/api/register', { email, password: PW, invite: inv });
  assert.equal((await reg('2.0.0.1', 'a@example.com', '')).status, 403);
  // 沒有邀請的人看不出哪些 Email 已註冊
  assert.equal((await reg('2.0.0.1', 'owner@example.com', 'bad')).status, 403);
  // 註冊失敗不會用掉邀請
  assert.equal((await reg('2.0.0.1', 'line@example.com')).status, 409);
  const both = await Promise.all([reg('2.0.0.2', 'c1@example.com'), reg('2.0.0.3', 'c2@example.com')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 403]);
  const c2 = await invite();
  await api('DELETE', `/api/admin/invites/${(await api('GET', '/api/admin')).body.invites[0].id}`);
  assert.equal((await reg('2.0.0.4', 'd@example.com', c2)).status, 403);
  const c3 = await invite();
  await db.query(`UPDATE invites SET expires_at = now() - interval '1 minute' WHERE used_at IS NULL`);
  assert.equal((await reg('2.0.0.4', 'd@example.com', c3)).status, 403);
  await api('PUT', '/api/admin/site', { registration: 'closed' });
  assert.equal((await reg('2.0.0.5', 'd@example.com', c3)).status, 403);
  await api('PUT', '/api/admin/site', { registration: 'invite' });
});

test('帳號隔離：別人的資料讀不到也改不了，管理功能與金鑰看不到', async () => {
  const eve = await join('eve@example.com');
  const [tpl] = (await api('GET', '/api/templates')).body;
  aiReply = () => '{"reply":"Hi","better":null,"why":null,"hint":null}';
  const talk = (await api('POST', '/api/speaking', { scenario: '問路' })).body.id;
  const before = JSON.stringify((await api('GET', `/api/notes/${noteId}`)).body);
  assert.equal((await eve('GET', '/api/notes')).body.total, 0);
  assert.equal((await eve('GET', '/api/notes?q=resil')).body.total, 0);
  assert.equal((await eve('GET', `/api/notes?template=${tpl.id}&weak=1`)).body.total, 0);
  assert.equal((await eve('GET', '/api/notes.csv')).body.trim().split('\r\n').length, 1);
  assert.deepEqual((await eve('GET', '/api/review')).body, []);
  assert.deepEqual((await eve('GET', '/api/practice/listening-quiz')).body, []);
  assert.equal((await eve('POST', '/api/practice/passage')).status, 409);
  const st = (await eve('GET', '/api/stats?range=all')).body;
  assert.deepEqual([st.totals.notes, st.activity, st.skills, st.mistakes, st.mastery], [0, [], [], [], []]);
  for (const [m, p, b] of [
    ['GET', `/api/notes/${noteId}`], ['PUT', `/api/notes/${noteId}`, { title: 'x' }], ['DELETE', `/api/notes/${noteId}`], ['POST', `/api/notes/${noteId}/regenerate`, {}],
    ['POST', `/api/review/${noteId}`, { rating: 'good' }], ['POST', '/api/practice/sentence', { note_id: noteId, sentence: 'x' }], ['POST', '/api/practice/pronunciation', { note_id: noteId, heard: 'x' }],
    ['POST', '/api/practice/dictation', { note_id: noteId, expected: 'x', answer: 'x' }], ['POST', '/api/practice/listening-quiz', { note_id: noteId, choice: 'x' }],
    ['PUT', `/api/templates/${tpl.id}`, tpl], ['DELETE', `/api/templates/${tpl.id}`], ['POST', '/api/notes', { title: 'x', template_id: tpl.id }], ['POST', `/api/speaking/${talk}/turns`, { text: 'x' }],
  ] as [string, string, any?][]) assert.equal((await eve(m, p, b)).status, 404, `${m} ${p}`);
  assert.equal(JSON.stringify((await api('GET', `/api/notes/${noteId}`)).body), before);
  for (const [m, p, b] of [
    ['GET', '/api/admin'], ['PUT', '/api/admin/site', { registration: 'open' }], ['POST', '/api/admin/invites'], ['DELETE', '/api/admin/invites/1'], ['PUT', '/api/admin/users/1', { disabled: true }], ['POST', '/api/admin/users/1/reset'], ['DELETE', '/api/admin/users/1'],
    ['PUT', '/api/settings/ai', { default: 'openai' }], ['PUT', '/api/settings/stt', { stt: 'openai' }], ['PUT', '/api/settings/secrets/openai', { value: 'x' }], ['POST', '/api/settings/ai/test', { provider: 'custom' }], ['POST', '/api/line/test'],
  ] as [string, string, any?][]) assert.equal((await eve(m, p, b)).status, 403, `${m} ${p}`);
  const s = (await eve('GET', '/api/settings')).body;
  assert.ok(s.providers.every((p: any) => p.key === ''));
  assert.deepEqual([s.ai.username, ...Object.values(s.ai.baseUrls)], ['', '', '', '']);
  assert.equal((await eve('GET', '/api/line')).body.secret, '');
  // 各自的設定互不影響
  await eve('PUT', '/api/settings/general', { displayName: 'Eve', languages: ['fr-FR'] });
  assert.ok(!(await api('GET', '/api/settings')).body.general.languages.includes('fr-FR'));
  await eve('DELETE', '/api/line/users');
  assert.equal((await api('GET', '/api/line')).body.linked, 1);
});

test('每日 AI 上限：同時送出也不會超過，管理者不受限；錯誤細節不外洩', async () => {
  const bob = await join('bob@example.com');
  await api('PUT', '/api/admin/site', { dailyAiLimit: 3 });
  aiReply = () => '{"meaning":"x"}';
  const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => bob('POST', '/api/notes', { title: `word${i}`, ai: true })));
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 201, 201, 429, 429, 429]);
  assert.deepEqual((await bob('GET', '/api/settings')).body.usage, { used: 3, limit: 3 });
  assert.equal((await api('POST', '/api/notes', { title: 'admin word', ai: true })).status, 201);
  await api('PUT', '/api/admin/site', { dailyAiLimit: 50 });
  await api('PUT', '/api/settings/secrets/custom', { value: 'sk-wrong-key' });
  const bad = await bob('POST', '/api/notes', { title: 'oops', ai: true });
  assert.equal(bad.body.error, 'AI 目前無法使用，請稍後再試');
  await api('PUT', '/api/settings/secrets/custom', { value: 'sk-custom-1234567890' });
});

test('邊產生邊回傳：保留自己填的內容，中斷時不寫入，重複的單字直接重用', async () => {
  await api('PUT', '/api/settings/secrets/kotonoha', { value: 'pw-123456789012' });
  await api('PUT', '/api/settings/ai', { default: 'kotonoha' });
  const chats = () => kotonohaCalls.filter((c) => c.path === '/api/chat').length;
  streamText = '{"meaning":"生動的","phonetic":"/x/","examples":[{"text":"A vivid \\"dream\\".","translation":"夢"}],"related":["≈ bright"]}';
  const n = (await api('POST', '/api/notes', { title: 'vivid', data: { phonetic: '我填的' } })).body;
  const r = await events(`/api/notes/${n.id}/regenerate`, { keep: true });
  assert.ok(r.list.some((e) => e.partial));
  assert.equal(r.list.at(-1).done.data.meaning, '生動的');
  assert.equal(r.list.at(-1).done.data.phonetic, '我填的');
  assert.equal(r.list.at(-1).done.data.examples[0].text, 'A vivid "dream".');
  assert.equal(kotonohaCalls.at(-1)!.body.format.type, 'object');
  // 另一個人查同一個字：不呼叫 AI，也不算次數
  const zoe = await join('zoe@example.com'), yan = await join('yan@example.com');
  await zoe('POST', '/api/notes', { title: 'vivid', ai: true });
  const before = chats(), y = await yan('POST', '/api/notes', { title: 'Vivid', ai: true });
  assert.equal(y.body.data.phonetic, '/x/');
  assert.equal(chats(), before);
  assert.equal((await yan('GET', '/api/settings')).body.usage.used, 0);
  // 重新產生不用舊答案；中途斷線不會寫入一半的內容，也會重試
  streamText = '{"meaning":"壞'; streamEnd = '';
  const bad = await events(`/api/notes/${n.id}/regenerate`, {});
  assert.match(bad.list.at(-1).error, /串流中斷/);
  assert.equal((await api('GET', `/api/notes/${n.id}`)).body.data.meaning, '生動的');
  streamText = '{"meaning":"新的解釋"}'; streamEnd = 'event: done\ndata: {}\n\n';
  assert.equal((await events(`/api/notes/${n.id}/regenerate`, {})).list.at(-1).done.data.meaning, '新的解釋');
  // 還沒開始輸出前的錯誤照一般方式回應
  assert.equal((await events('/api/notes/999999/regenerate', {})).status, 404);
  // 口說
  streamText = '{"reply":"Hi","better":null,"why":null,"hint":"x"}';
  const talk = (await api('POST', '/api/speaking', { scenario: '問路' })).body;
  assert.equal(talk.error, undefined, talk.error);
  const turn = await events(`/api/speaking/${talk.id}/turns`, { text: 'hello' });
  assert.equal(turn.list.at(-1).done.messages.at(-1).content, 'Hi');
  await api('PUT', '/api/settings/ai', { default: 'custom' });
});

test('只有漢字時由 AI 分辨中文與日文；判斷不了也能新增，之後可以改語言', async () => {
  await api('PUT', '/api/settings/ai', { default: 'custom' });
  const old = aiReply, asked: string[] = [];
  let language = '{"language":"zh-TW"}';
  aiReply = (b: any) => { const sys = b.messages[0].content; asked.push(sys); return sys.includes('判斷使用者輸入') ? language : '{"meaning":"新的意思","mynote":"x"}'; };
  const list = (await api('GET', '/api/templates')).body, name = (n: any) => list.find((t: any) => t.id === n.template_id).name;
  const add = async (title: string) => (await api('POST', '/api/notes', { title })).body;
  const zh = await add('蒸蛋');
  assert.equal(zh.language, 'zh-TW'); assert.equal(name(zh), '通用單字');
  language = '{"language":"ja-JP"}';
  const ja = await add('勉強');
  assert.equal(ja.language, 'ja-JP'); assert.equal(name(ja), '日文漢字');
  // 有假名或英文時不用問
  const n = asked.length; await add('食べ物'); await add('lantern'); assert.equal(asked.length, n);
  // AI 亂回答時照樣存檔
  language = '{"language":"xx"}';
  assert.equal((await add('早餐')).language, 'ja-JP');
  // 改語言：換範本、重新解釋、保留自己的筆記
  await api('PUT', `/api/notes/${ja.id}`, { data: { mynote: '自己寫的' } });
  const r = (await api('POST', `/api/notes/${ja.id}/regenerate`, { language: 'zh-TW' })).body;
  assert.equal(r.language, 'zh-TW'); assert.equal(name(r), '通用單字');
  assert.equal(r.data.meaning, '新的意思'); assert.equal(r.data.mynote, '自己寫的');
  assert.equal((await api('POST', `/api/notes/${ja.id}/regenerate`, { language: '中文' })).status, 400);
  aiReply = old;
});

test('用意思反查：列出各語言的說法，選了才存，重複查不會多存', async () => {
  await api('PUT', '/api/settings/ai', { default: 'custom' });
  const old = aiReply; let sys = '', asked = 0;
  const hit = (word: string, language: string) => ({ word, language, reading: 'r', meaning: '捨不得', note: '' });
  aiReply = (b: any) => { asked++; sys = b.messages[0].content; return JSON.stringify({ items: [hit('名残惜しい', 'ja-JP'), hit('reluctant to part', 'en-US'), hit('Reluctant to part', 'en-US'), hit('捨不得', 'zh-TW'), { word: '', language: 'en-US' }] }); };
  const total = async () => (await api('GET', '/api/notes')).body.total, before = await total();
  const r = await api('POST', '/api/lookup', { text: '捨不得' });
  assert.equal(r.status, 200);
  // 不列中文，重複與空白的丟掉，目前在學的語言放前面
  assert.deepEqual(r.body.items.map((x: any) => x.word), ['reluctant to part', '名残惜しい']);
  assert.ok(!sys.includes('zh-TW'));
  assert.equal(await total(), before);
  assert.equal((await api('POST', '/api/lookup', { text: ' ' })).status, 400);
  assert.equal((await api('POST', '/api/lookup', { text: 'x'.repeat(201) })).status, 400);
  // 已知語言時不用再問 AI；同一個字再查一次會回原本的筆記
  asked = 0;
  const pick = () => api('POST', '/api/notes', { title: '残念', language: 'ja-JP', reuse: true });
  const first = await pick(), again = await pick();
  assert.deepEqual([first.status, again.status, asked], [201, 200, 0]);
  assert.equal(first.body.language, 'ja-JP'); assert.equal(again.body.id, first.body.id);
  assert.equal(await total(), before + 1);
  const eve = await join('lookup@example.com');
  assert.notEqual((await eve('POST', '/api/notes', { title: '残念', language: 'ja-JP', reuse: true })).body.id, first.body.id);
  aiReply = () => '{"items":[]}';
  assert.equal((await api('POST', '/api/lookup', { text: '捨不得' })).status, 502);
  aiReply = old;
});

test('點句子裡的單字：標出位置問 AI，不存筆記', async () => {
  await api('PUT', '/api/settings/ai', { default: 'custom' });
  const old = aiReply; let sent = '';
  aiReply = (b: any) => { sent = b.messages.at(-1).content; return JSON.stringify({ word: '【give up】', reading: '/ɡɪv/', meaning: ' 放棄 ', note: null }); };
  const total = async () => (await api('GET', '/api/notes')).body.total, before = await total();
  const text = 'He gave it to her and gave up.', at = text.lastIndexOf('gave');
  const body = { text, at, word: 'gave', language: 'en-US' };
  const r = await api('POST', '/api/gloss', body);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { word: 'give up', reading: '/ɡɪv/', meaning: '放棄', note: '' });
  assert.ok(sent.includes('He gave it to her and 【gave】 up.'));
  assert.equal(await total(), before);
  for (const bad of [{ at: at + 1 }, { at: -1 }, { at: 'x' }, { word: '' }, { language: '英文' }, { text: text + 'x'.repeat(500) }]) assert.equal((await api('POST', '/api/gloss', { ...body, ...bad })).status, 400);
  aiReply = () => '{"word":"give"}';
  assert.equal((await api('POST', '/api/gloss', body)).status, 502);
  aiReply = old;
});

test('自選單字複習：照順序、提前答對不動排程、各帳號分開', async () => {
  const make = async (title: string) => (await api('POST', '/api/notes', { title, language: 'en-US', data: { meaning: 'x', examples: [{ text: 'A full sentence.', translation: '' }] } })).body;
  const a = await make('pick a'), b = await make('pick b');
  const list = async (ids: string, who = api) => (await who('GET', `/api/review?ids=${ids}`));
  assert.deepEqual((await list(`${b.id},${a.id},${b.id}`)).body.map((n: any) => n.id), [b.id, a.id]);
  const eve = await join('pick@example.com');
  assert.deepEqual((await list(`${a.id}`, eve)).body, []);
  assert.equal((await eve('POST', `/api/review/${a.id}/train`, { missed: false })).status, 404);
  for (const bad of ['', 'x', '1;2', '99999999999', Array.from({ length: 31 }, (_, i) => i + 1).join(',')]) assert.equal((await list(bad)).status, 400);
  const train = async (missed: boolean) => (await api('POST', `/api/review/${a.id}/train`, { missed })).body;
  const first = await train(false);
  assert.deepEqual([first.reps, first.interval_days], [1, 2]);
  // 還沒到期：答對不變，答錯才重排
  const early = await train(false);
  assert.deepEqual([early.reps, early.due_at], [1, first.due_at]);
  const miss = await train(true);
  assert.deepEqual([miss.reps, miss.mistakes, miss.interval_days], [2, 1, 2]);
  const say = async (text?: string) => (await api('POST', '/api/practice/pronunciation', { note_id: a.id, heard: 'a full sentence', text })).body.score;
  assert.equal(await say('A full sentence.'), 100); assert.ok(await say('something else') < 100); assert.ok(await say() < 100);
  await api('PUT', '/api/settings/ai', { default: 'custom' });
  const old = aiReply; aiReply = () => '{"tip":" 想像一個畫面 "}';
  assert.deepEqual((await api('POST', '/api/practice/mnemonic', { note_id: a.id })).body, { tip: '想像一個畫面' });
  aiReply = old;
});

test('標籤：建立、篩選、時間標籤依加入日期，且各帳號分開', async () => {
  const make = async (title: string, body = {}) => (await api('POST', '/api/notes', { title, data: { meaning: 'x' }, language: 'en-US', ...body })).body;
  const a = await make('tag one', { tags: [' #工作 ', '工作', 'Trip', 'trip', ''] }), b = await make('tag two');
  assert.deepEqual(a.tags, ['工作', 'Trip']); assert.deepEqual(b.tags, []);
  const ids = async (q: string) => (await api('GET', `/api/notes?${q}`)).body.items.map((n: any) => n.id);
  assert.deepEqual(await ids('tag=' + encodeURIComponent('工作')), [a.id]);
  const put = (tags: unknown) => api('PUT', `/api/notes/${b.id}`, { tags });
  assert.deepEqual((await put(['工作'])).body.tags, ['工作']);
  // 只改內容時不動標籤
  assert.deepEqual((await api('PUT', `/api/notes/${b.id}`, { data: { meaning: 'y' } })).body.tags, ['工作']);
  for (const bad of ['x', ['x'.repeat(31)], Array.from({ length: 21 }, (_, i) => `t${i}`)]) assert.equal((await put(bad)).status, 400);
  await db.query(`UPDATE notes SET created_at = '2020-02-15T12:00:00Z' WHERE id = $1`, [a.id]);
  assert.deepEqual(await ids('when=2020-02'), [a.id]); assert.deepEqual(await ids('when=2020-02-15'), [a.id]); assert.deepEqual(await ids('when=2020-03'), []);
  assert.ok((await ids('when=today')).includes(b.id)); assert.ok(!(await ids('when=week')).includes(a.id)); assert.ok(!(await ids('when=yesterday')).includes(b.id));
  assert.equal((await api('GET', "/api/notes?when=2020-02'")).status, 400);
  const t = (await api('GET', '/api/tags')).body;
  assert.deepEqual(t.tags.find((x: any) => x.name === '工作'), { name: '工作', n: 2 });
  assert.deepEqual(t.months.at(-1), { month: '2020-02', n: 1 }); assert.ok(t.recent.today >= 1 && t.recent.week >= t.recent.today);
  const eve = await join('tags@example.com');
  assert.deepEqual((await eve('GET', '/api/tags')).body, { tags: [], months: [], recent: { today: 0, yesterday: 0, week: 0 } });
});

test('登入、換密碼、重設、停用與刪除帳號', async () => {
  const amy = await join('amy@example.com');
  const { id } = (await amy('GET', '/api/session')).body.user;
  const login = (ip: string, password: string, email = 'AMY@example.com') => from(ip, '/api/login', { email, password });
  const second = as((await login('3.0.0.1', PW)).headers['set-cookie'][0].split(';')[0]);
  assert.equal((await second('GET', '/api/notes')).status, 200);
  assert.equal((await amy('PUT', '/api/account/password', { current: 'wrong password', password: 'another long pw' })).status, 403);
  assert.equal((await amy('PUT', '/api/account/password', { current: PW, password: 'another long pw' })).status, 204);
  assert.equal((await second('GET', '/api/notes')).status, 401);
  assert.equal((await amy('GET', '/api/notes')).status, 200);
  assert.equal((await login('3.0.0.1', PW)).status, 401);
  // 重設連結只能用一次，並登出所有裝置
  const { token } = (await api('POST', `/api/admin/users/${id}/reset`)).body;
  assert.equal((await from('3.0.0.1', '/api/reset', { token, password: 'reset long pw' })).status, 200);
  assert.equal((await from('3.0.0.1', '/api/reset', { token, password: 'reset long pw' })).status, 403);
  assert.equal((await amy('GET', '/api/notes')).status, 401);
  const again = as((await login('3.0.0.1', 'reset long pw')).headers['set-cookie'][0].split(';')[0]);
  await again('POST', '/api/logout');
  assert.equal((await again('GET', '/api/notes')).status, 401);
  // 停用
  const third = as((await login('3.0.0.1', 'reset long pw')).headers['set-cookie'][0].split(';')[0]);
  await third('POST', '/api/notes', { title: 'bye' });
  await api('PUT', `/api/admin/users/${id}`, { disabled: true });
  assert.equal((await third('GET', '/api/notes')).status, 401);
  assert.equal((await login('3.0.0.1', 'reset long pw')).status, 403);
  await api('PUT', `/api/admin/users/${id}`, { disabled: false });
  // 刪除
  const last = as((await login('3.0.0.1', 'reset long pw')).headers['set-cookie'][0].split(';')[0]);
  assert.equal((await last('POST', '/api/account/delete', { current: 'nope nope nope' })).status, 403);
  assert.equal((await last('POST', '/api/account/delete', { current: 'reset long pw' })).status, 204);
  assert.equal((await db.one(`SELECT count(*)::int AS n FROM notes WHERE user_id = ${id}`))!.n, 0);
  const me = (await api('GET', '/api/session')).body.user.id;
  assert.equal((await api('DELETE', `/api/admin/users/${me}`)).status, 409);
  assert.equal((await api('POST', '/api/account/delete', { current: PW })).status, 409);
  // 猜密碼會被擋下
  const tries = [];
  for (let i = 0; i < 11; i++) tries.push((await login('3.0.0.9', 'guess', 'eve@example.com')).status);
  assert.deepEqual([tries[0], tries.at(-1)], [401, 429]);
});

test('API token：只能新增筆記；資料庫只留雜湊；撤銷後失效', async () => {
  const { newApiToken, hashApiToken } = await import('../src/access.ts');
  const token = newApiToken(), me = (await api('GET', '/api/session')).body.user.id;
  await db.query('INSERT INTO api_tokens (user_id, name, token_hash) VALUES ($1, $2, $3)', [me, 'test', hashApiToken(token)]);
  const call = async (t: string, method: string, path: string, body?: unknown) => {
    const r = await realFetch(base + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  assert.equal((await db.one('SELECT 1 FROM api_tokens WHERE token_hash = $1', [token])), undefined);
  const made = await call(token, 'POST', '/api/notes', { title: 'api token word' });
  assert.equal(made.status, 201);
  assert.equal((await api('GET', `/api/notes/${made.body.id}`)).body.title, 'api token word');
  assert.ok((await db.one('SELECT last_used_at FROM api_tokens WHERE token_hash = $1', [hashApiToken(token)]))!.last_used_at);
  // 只開放新增筆記
  for (const [method, path] of [['GET', '/api/notes'], ['DELETE', `/api/notes/${made.body.id}`], ['GET', '/api/admin'], ['POST', '/api/account/logout-others']]) assert.equal((await call(token, method, path)).status, 403, `${method} ${path}`);
  // 錯的、格式不對的 token 都不能用
  assert.equal((await call(newApiToken(), 'POST', '/api/notes', { title: 'x' })).status, 401);
  assert.equal((await call('lxn_short', 'POST', '/api/notes', { title: 'x' })).status, 401);
  // 撤銷後立刻失效
  await db.query('DELETE FROM api_tokens WHERE token_hash = $1', [hashApiToken(token)]);
  assert.equal((await call(token, 'POST', '/api/notes', { title: 'x' })).status, 401);
});
