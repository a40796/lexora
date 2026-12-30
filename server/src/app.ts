import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { one, pool, query, insertTemplate } from './db.ts';
import { HttpError, parseTemplateInput, type Template } from './templates.ts';
import { languageCode, sameLanguage } from './language.ts';
import { createNote, ensureTemplates, findNote, getNote, getTemplate, listTags, logPractice, pickTemplate, rate, regenerate, train, updateNote, whenSql, type Note } from './notes.ts';
import { env } from './env.ts';
import { callProvider, converse, correctSentence, distractors, findWords, glossWord, isConfigured, mnemonic, passage, type ChatMessage } from './ai.ts';
import { PROVIDER_IDS, SECRET_ENV, TASKS, aiSettings, generalSettings, getSecret, maskSecret, saveGeneral, setSecret, siteSettings, setSetting, type ProviderId, type SecretId } from './settings.ts';
import { RATINGS, previews, type Rating } from './srs.ts';
import { compare } from './text.ts';
import { stats } from './stats.ts';
import { transcribe } from './speech.ts';
import { botInfo, handleEvent, newLinkCode, validSignature } from './line.ts';
import { accountRoutes, adminOnly, adminRoutes, guard, publicRoutes, resume } from './access.ts';
import { isAdmin, me, uid } from './context.ts';
import { aiUsed } from './usage.ts';

const isProvider = (v: unknown): v is ProviderId => PROVIDER_IDS.includes(v as ProviderId);
const httpUrl = (v: unknown) => {
  const s = String(v ?? '').trim();
  if (s && !/^https?:\/\/[^\s]+$/.test(s)) throw new HttpError(400, '網址要以 http:// 或 https:// 開頭');
  return s;
};

/** 邊產生邊回傳；還沒送出任何內容前的錯誤照一般方式回應。中途離開頁面也會做完並存檔 */
async function streamed(res: Response, work: (emit: (data: object) => void) => Promise<object>) {
  let last = 0;
  const write = (event: object) => {
    if (!res.headersSent) { res.set({ 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' }); res.flushHeaders(); }
    if (!res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  try {
    const done = await work((partial) => { if (Date.now() - last >= 80) { last = Date.now(); write({ partial }); } });
    write({ done });
  } catch (e: any) {
    if (!res.headersSent) throw e;
    if (!(e instanceof HttpError)) console.error(e);
    write({ error: e instanceof HttpError ? e.message : '伺服器發生錯誤' });
  }
  res.end();
}
const wantsStream = (req: Request) => !!req.get('accept')?.includes('text/event-stream');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // 對外網址一律走 HTTPS，避免登入密碼以明文傳送
  app.use((req, res, next) => {
    if (req.headers['x-forwarded-proto'] === 'http' && req.headers['cf-connecting-ip']) return void res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
    if (!/^\/assets\//.test(req.path)) res.setHeader('cache-control', 'no-cache');
    next();
  });

  // LINE 需要原始內容驗證簽章，必須在 json parser 與存取控制之前
  app.post('/api/line/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!validSignature(body, req.get('x-line-signature'), await getSecret('line_secret'))) return void res.status(401).end();
    const events = JSON.parse(body.toString('utf8')).events ?? [];
    res.status(200).end();
    for (const ev of events) handleEvent(ev).catch((e) => console.error('LINE 事件處理失敗', e.message));
  });

  // 其他網站（包含同網域下的別的子網域）不能代替使用者送出變更
  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) return void res.status(403).json({ error: '請求來源不正確' });
    next();
  });
  app.use((_req, res, next) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  const api = express.Router();
  api.get('/health', async (_q, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });
  publicRoutes(api);
  api.use(guard);
  accountRoutes(api);
  adminRoutes(api);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

  // ── 範本 ──
  api.get('/templates', async (_q, res) => { res.json(await query('SELECT * FROM templates WHERE user_id = $1 ORDER BY position, id', [uid()])); });
  api.post('/templates', async (req, res) => {
    const t = parseTemplateInput(req.body);
    if ((await one<{ n: number }>('SELECT count(*)::int AS n FROM templates WHERE user_id = $1', [uid()]))!.n >= 50) throw new HttpError(409, '範本數量已達上限');
    res.status(201).json(await insertTemplate(t));
  });
  api.put('/templates/:id', async (req, res) => {
    const { id } = await getTemplate(req.params.id);
    const t = parseTemplateInput(req.body);
    res.json(await one('UPDATE templates SET name=$2, language=$3, kind=$4, fields=$5, ai_prompt=$6 WHERE id=$1 RETURNING *', [id, t.name, t.language, t.kind, JSON.stringify(t.fields), t.ai_prompt]));
  });
  api.delete('/templates/:id', async (req, res) => {
    const { id } = await getTemplate(req.params.id);
    const { n } = (await one<{ n: number }>('SELECT count(*)::int AS n FROM notes WHERE template_id = $1', [id]))!;
    if (n) throw new HttpError(409, `還有 ${n} 則筆記使用這個範本，無法刪除`);
    if ((await one<{ n: number }>('SELECT count(*)::int AS n FROM templates WHERE user_id = $1', [uid()]))!.n <= 1) throw new HttpError(409, '至少要保留一個範本');
    await query('DELETE FROM templates WHERE id = $1', [id]);
    res.status(204).end();
  });

  // ── 筆記 ──
  const filter = (q: any) => {
    const where = ['user_id = $1'], params: unknown[] = [uid()];
    const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replaceAll('?', `$${params.length}`)); };
    // 搜尋整份內容，% 與 _ 視為一般文字
    if (q.q) add(`(title || ' ' || data::text) ILIKE ?`, `%${String(q.q).replace(/[\\%_]/g, '\\$&')}%`);
    if (q.template) add('template_id = ?', Number(q.template) || 0);
    if (q.source) add('source = ?', String(q.source));
    if (q.weak) where.push('mistakes >= 2');
    if (q.tag) add('? = ANY(tags)', String(q.tag));
    if (q.when) add(whenSql(String(q.when), '(created_at AT TIME ZONE ?)::date', '(now() AT TIME ZONE ?)::date'), env.timeZone);
    return { sql: 'WHERE ' + where.join(' AND '), params };
  };
  api.get('/notes', async (req, res) => {
    const f = filter(req.query);
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200), offset = Math.max(Number(req.query.offset) || 0, 0);
    const [items, count] = await Promise.all([
      query(`SELECT * FROM notes ${f.sql} ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, f.params),
      one<{ n: number }>(`SELECT count(*)::int AS n FROM notes ${f.sql}`, f.params),
    ]);
    res.json({ items, total: count!.n });
  });
  api.get('/tags', async (_q, res) => { res.json(await listTags()); });
  api.get('/notes.csv', async (req, res) => {
    const f = filter(req.query);
    const [notes, templates] = await Promise.all([query<Note>(`SELECT * FROM notes ${f.sql} ORDER BY id`, f.params), query<Template>('SELECT * FROM templates WHERE user_id = $1 ORDER BY position, id', [uid()])]);
    const names = [...new Set(templates.flatMap((t) => t.fields.filter((x) => !x.title).map((x) => x.name)))];
    const flat = (v: any): string => Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? `${x.text} ${x.translation}`.trim() : x)).join('\n') : String(v ?? '');
    // 開頭是公式符號時加單引號，避免試算表把內容當公式執行
    const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""')}"`;
    const rows = notes.map((n) => {
      const t = templates.find((x) => x.id === n.template_id)!;
      const byName = Object.fromEntries(t.fields.map((x) => [x.name, flat(n.data[x.key])]));
      return [n.title, t.name, n.language, n.source, `${n.mastery}/5`, new Date(n.due_at).toISOString(), n.tags.join(' '), ...names.map((k) => byName[k] ?? '')];
    });
    res.type('text/csv; charset=utf-8').attachment('language-notes.csv')
      .send('\ufeff' + [['標題', '範本', '語言', '來源', '熟練度', '下次複習', '標籤', ...names], ...rows].map((r) => r.map(cell).join(',')).join('\r\n'));
  });
  api.get('/notes/:id', async (req, res) => { res.json(await getNote(req.params.id)); });
  api.post('/notes', async (req, res) => {
    const found = req.body.reuse ? await findNote(String(req.body.title ?? ''), req.body.language) : undefined;
    if (found) return void res.json(found);
    const target = req.body.template_id ? { template_id: req.body.template_id, language: req.body.language } : await pickTemplate(String(req.body.title ?? ''), req.body.language);
    res.status(201).json(await createNote({ ...target, title: req.body.title, data: req.body.data, tags: req.body.tags, ai: !!req.body.ai }));
  });
  // 用意思反查單字；只列出候選，選了才存成筆記
  api.post('/lookup', async (req, res) => {
    const text = String(req.body.text ?? '').trim();
    if (!text) throw new HttpError(400, '請輸入要查的意思');
    if (text.length > 200) throw new HttpError(400, '描述太長，請控制在 200 字以內');
    const g = await generalSettings();
    const all = [...new Set([g.language, ...g.languages])], foreign = all.filter((l) => !sameLanguage(l, 'zh'));
    res.json({ items: await findWords(text, (foreign.length ? foreign : all).slice(0, 3)) });
  });
  // 點句子裡的單字看翻譯；at 是單字在句子裡的位置，同一個字出現兩次時才知道是哪一個
  api.post('/gloss', async (req, res) => {
    const text = String(req.body.text ?? ''), word = String(req.body.word ?? ''), at = Number(req.body.at);
    if (!word.trim() || !Number.isInteger(at) || at < 0 || text.slice(at, at + word.length) !== word) throw new HttpError(400, '找不到要翻譯的單字');
    if (text.length > 500) throw new HttpError(400, '內容太長，請控制在 500 字以內');
    res.json(await glossWord(text, at, word, languageCode(req.body.language)));
  });
  api.put('/notes/:id', async (req, res) => { res.json(await updateNote(req.params.id, req.body)); });
  api.post('/notes/:id/regenerate', async (req, res) => {
    const p = req.body?.provider;
    if (p && !isProvider(p)) throw new HttpError(400, '不認得的 AI 服務');
    // 指定服務會用到管理者的付費金鑰，只有管理者可以選
    const keep = !!req.body?.keep, language = req.body?.language;
    const options = { force: isAdmin() ? p : undefined, fresh: !keep && language === undefined, keep, language };
    if (!wantsStream(req)) return void res.json(await regenerate(req.params.id, options));
    await streamed(res, (emit) => regenerate(req.params.id, { ...options, onData: emit }));
  });
  api.delete('/notes/:id', async (req, res) => {
    const { id } = await getNote(req.params.id);
    await query('DELETE FROM notes WHERE id = $1', [id]);
    res.status(204).end();
  });

  // ── 複習與練習 ──
  api.get('/review', async (req, res) => {
    // 自選單字：不管到期了沒，照勾選的順序
    if (req.query.ids !== undefined) {
      const ids = [...new Set(String(req.query.ids).split(',').map(Number))];
      if (ids.length > 30 || ids.some((x) => !Number.isInteger(x) || x < 1 || x > 2147483647)) throw new HttpError(400, '單字選擇不正確，一次最多 30 個');
      const picked = await query<Note>('SELECT * FROM notes WHERE user_id = $1 AND id = ANY($2::int[]) ORDER BY array_position($2::int[], id)', [uid(), ids]);
      return void res.json(picked.map((n) => ({ ...n, previews: previews(n) })));
    }
    const notes = await query<Note>('SELECT * FROM notes WHERE user_id = $1 AND due_at <= now() ORDER BY (reps = 0), due_at LIMIT 30', [uid()]);
    res.json(notes.map((n) => ({ ...n, previews: previews(n) })));
  });
  api.post('/review/:id', async (req, res) => {
    const { rating, kind = 'flashcard' } = req.body;
    if (!RATINGS.includes(rating)) throw new HttpError(400, '評分不正確');
    if (!['flashcard', 'spelling', 'sentence'].includes(kind)) throw new HttpError(400, '練習類型不正確');
    res.json(await rate(await getNote(req.params.id), rating as Rating, kind));
  });
  api.post('/review/:id/train', async (req, res) => { res.json(await train(await getNote(req.params.id), !!req.body.missed)); });
  api.post('/practice/mnemonic', async (req, res) => {
    const note = await getNote(req.body.note_id);
    res.json({ tip: await mnemonic(note.title, String(note.data.meaning ?? ''), note.language) });
  });
  api.post('/practice/sentence', async (req, res) => {
    const note = await getNote(req.body.note_id);
    const sentence = String(req.body.sentence ?? '').trim().slice(0, 1000);
    if (!sentence) throw new HttpError(400, '請先造一個句子');
    res.json(await correctSentence(note.title, sentence, note.language));
  });
  // 只比對「辨識出的文字」和目標文字；不是音素層級的發音評分
  api.post('/practice/pronunciation', async (req, res) => {
    const note = await getNote(req.body.note_id);
    const heard = String(req.body.heard ?? '').slice(0, 1000);
    // 也可以跟讀這則筆記的例句
    const text = Array.isArray(note.data.examples) && note.data.examples.some((e: any) => e?.text === req.body.text) ? String(req.body.text) : note.title;
    const r = compare(text, heard);
    await logPractice('pronunciation', r.score, note.id, { heard });
    res.json({ ...r, heard });
  });
  api.post('/practice/dictation', async (req, res) => {
    const expected = String(req.body.expected ?? '').slice(0, 2000), answer = String(req.body.answer ?? '').slice(0, 2000);
    if (!expected) throw new HttpError(400, '缺少題目');
    const r = compare(expected, answer);
    const note = req.body.note_id ? await getNote(req.body.note_id) : null;
    await logPractice('listening', r.score, note?.id ?? null, { mode: 'dictation' });
    res.json(r);
  });
  api.get('/practice/listening-quiz', async (_q, res) => {
    const notes = await query<Note>(`SELECT * FROM notes WHERE user_id = $1 AND coalesce(data->>'meaning','') <> '' ORDER BY random() LIMIT 10`, [uid()]);
    const all = await query<{ id: number; m: string; language: string }>(`SELECT id, data->>'meaning' AS m, language FROM notes WHERE user_id = $1 AND coalesce(data->>'meaning','') <> '' ORDER BY random() LIMIT 200`, [uid()]);
    const out = [];
    for (const n of notes) {
      const answer = String(n.data.meaning);
      let wrong = [...new Set(all.filter((x) => x.id !== n.id && x.language === n.language && x.m !== answer).map((x) => x.m))].sort(() => Math.random() - 0.5).slice(0, 2);
      if (wrong.length < 2) wrong = await distractors(n.title, answer).catch(() => wrong);
      if (wrong.length) out.push({ note_id: n.id, title: n.title, language: n.language, answer, options: [answer, ...wrong].sort(() => Math.random() - 0.5) });
    }
    res.json(out);
  });
  api.post('/practice/listening-quiz', async (req, res) => {
    const note = await getNote(req.body.note_id);
    await logPractice('listening', req.body.choice === note.data.meaning ? 100 : 0, note.id, { mode: 'choice' });
    res.status(204).end();
  });
  api.post('/practice/passage', async (_q, res) => {
    const { language } = await generalSettings();
    const notes = await query<Note>('SELECT * FROM notes WHERE user_id = $2 AND language = $1 ORDER BY mastery, random() LIMIT 4', [language, uid()]);
    if (!notes.length) throw new HttpError(409, '還沒有這個語言的筆記，先新增幾則再來');
    res.json({ ...(await passage(notes.map((n) => n.title), language)), language, notes: notes.map((n) => ({ id: n.id, title: n.title })) });
  });
  api.post('/speaking', async (req, res) => {
    const scenario = String(req.body.scenario ?? '').trim().slice(0, 200);
    if (!scenario) throw new HttpError(400, '請選擇情境');
    const { language } = await generalSettings();
    const targets = (await query<{ title: string }>(`SELECT title FROM notes WHERE user_id = $2 AND language = $1 AND length(title) < 40 ORDER BY mastery, random() LIMIT 3`, [language, uid()])).map((x) => x.title);
    const r = await converse(scenario, language, targets, []);
    const messages = [{ role: 'assistant', content: r.reply, hint: r.hint }];
    res.status(201).json(await one('INSERT INTO speaking_sessions (user_id, scenario, language, targets, messages) VALUES ($1,$2,$3,$4,$5) RETURNING *', [uid(), scenario, language, JSON.stringify(targets), JSON.stringify(messages)]));
  });
  api.post('/speaking/:id/turns', async (req, res) => {
    const s = await one('SELECT * FROM speaking_sessions WHERE id = $1 AND user_id = $2', [Number(req.params.id) || 0, uid()]);
    if (!s) throw new HttpError(404, '找不到這段對話');
    const said = String(req.body.text ?? '').trim().slice(0, 1000);
    if (!said) throw new HttpError(400, '沒有聽到內容');
    // 對話必須由 user 開頭，補回啟動用的第一句
    const history: ChatMessage[] = [{ role: 'user', content: '（請你先開口，開始這個情境）' },
      ...s.messages.map((m: any) => ({ role: m.role, content: m.content })), { role: 'user', content: said }];
    const turn = async (onReply?: (reply: string, complete: boolean) => void) => {
      const r = await converse(s.scenario, s.language, s.targets, history, onReply);
      const messages = [...s.messages, { role: 'user', content: said, better: r.better, why: r.why }, { role: 'assistant', content: r.reply, hint: r.hint }];
      const saved = await one('UPDATE speaking_sessions SET messages = $2 WHERE id = $1 RETURNING *', [s.id, JSON.stringify(messages)]);
      await logPractice('speaking', null, null, { session: s.id });
      return saved!;
    };
    if (!wantsStream(req)) return void res.json(await turn());
    await streamed(res, (emit) => turn((reply, complete) => emit({ reply, complete })));
  });
  api.post('/transcribe', upload.single('audio'), resume, async (req, res) => {
    if (!req.file) throw new HttpError(400, '沒有收到錄音');
    const g = await generalSettings();
    const ext = /mp4|m4a|aac/.test(req.file.mimetype) ? 'm4a' : /wav/.test(req.file.mimetype) ? 'wav' : 'webm';
    const text = await transcribe(g.stt, new Blob([new Uint8Array(req.file.buffer)], { type: req.file.mimetype }), `voice.${ext}`, String(req.body.language || g.language));
    res.json({ text });
  });
  api.get('/stats', async (req, res) => { res.json(await stats(String(req.query.range ?? ''))); });

  // ── 設定 ──
  const settingsView = async () => {
    const [ai, general] = await Promise.all([aiSettings(), generalSettings()]);
    const site = await siteSettings(), admin = isAdmin();
    const providers = await Promise.all(PROVIDER_IDS.map(async (id) => ({ id, configured: await isConfigured(id, ai), key: id === 'ollama' || !admin ? '' : await maskSecret(id) })));
    return {
      // 模型、連線網址、帳號與金鑰只給管理者看
      ai: admin ? ai : { ...ai, username: '', models: Object.fromEntries(PROVIDER_IDS.map((id) => [id, ''])), baseUrls: { kotonoha: '', ollama: '', custom: '' } },
      general, providers, user: me(), usage: { used: await aiUsed(), limit: admin ? null : site.dailyAiLimit },
    };
  };
  api.get('/settings', async (_q, res) => { res.json(await settingsView()); });
  api.put('/settings/general', async (req, res) => {
    const g = await generalSettings(), b = req.body;
    const next = {
      displayName: String(b.displayName ?? g.displayName).trim().slice(0, 40),
      language: String(b.language ?? g.language),
      languages: g.languages,
      stt: g.stt,
      reminderEnabled: b.reminderEnabled ?? g.reminderEnabled,
      reminderTime: String(b.reminderTime ?? g.reminderTime),
    };
    if (b.languages !== undefined) {
      if (!Array.isArray(b.languages) || !b.languages.length || b.languages.length > 30) throw new HttpError(400, '至少要保留一種學習語言');
      next.languages = [...new Set<string>(b.languages.map(languageCode))];
      if (!next.languages.includes(next.language)) next.language = next.languages[0];
    }
    next.language = languageCode(next.language);
    if (!next.languages.includes(next.language)) next.languages = [...next.languages, next.language];
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(next.reminderTime)) throw new HttpError(400, '時間格式不正確');
    await saveGeneral(next);
    await ensureTemplates();
    res.json(await settingsView());
  });
  // 語音辨識服務是全站設定，會用到管理者的金鑰
  api.put('/settings/stt', adminOnly, async (req, res) => {
    if (!['browser', 'openai'].includes(req.body.stt)) throw new HttpError(400, '不支援的語音服務');
    await setSetting('stt', req.body.stt);
    res.json(await settingsView());
  });
  api.put('/settings/ai', adminOnly, async (req, res) => {
    const s = await aiSettings(), b = req.body;
    if (b.default !== undefined) { if (!isProvider(b.default)) throw new HttpError(400, '不認得的 AI 服務'); s.default = b.default; }
    if (b.fallback !== undefined) { if (b.fallback !== null && !isProvider(b.fallback)) throw new HttpError(400, '不認得的 AI 服務'); s.fallback = b.fallback; }
    for (const id of PROVIDER_IDS) if (b.models?.[id] !== undefined) s.models[id] = String(b.models[id]).trim();
    if (b.username !== undefined) s.username = String(b.username).trim().slice(0, 200);
    for (const id of ['kotonoha', 'ollama', 'custom'] as const) if (b.baseUrls?.[id] !== undefined) s.baseUrls[id] = httpUrl(b.baseUrls[id]);
    for (const t of TASKS) if (b.tasks && t in b.tasks) {
      if (b.tasks[t] === null) delete s.tasks[t];
      else if (isProvider(b.tasks[t])) s.tasks[t] = b.tasks[t];
      else throw new HttpError(400, '不認得的 AI 服務');
    }
    await setSetting('ai', s);
    res.json(await settingsView());
  });
  api.put('/settings/secrets/:id', adminOnly, async (req, res) => {
    if (!Object.hasOwn(SECRET_ENV, String(req.params.id))) throw new HttpError(404, '不認得的金鑰');
    if (req.params.id === 'line_token') bot = undefined;
    await setSecret(req.params.id as SecretId, String(req.body.value ?? '').trim());
    res.json(await settingsView());
  });
  api.post('/settings/ai/test', adminOnly, async (req, res) => {
    if (!isProvider(req.body.provider)) throw new HttpError(400, '不認得的 AI 服務');
    const started = Date.now();
    try {
      const r = await callProvider(req.body.provider, { system: '你是連線測試。', messages: [{ role: 'user', content: '只回覆 OK' }] });
      res.json({ ok: true, model: r.model, ms: Date.now() - started });
    } catch (e: any) { res.json({ ok: false, error: e.message }); }
  });

  // ── LINE ──
  let bot: { at: number; id: string } | undefined;
  /** 讓使用者加入好友用的 bot id；一小時查一次 */
  const botId = async () => {
    if (!(await getSecret('line_token'))) return '';
    if (!bot || bot.at < Date.now() - 3600_000) bot = { at: Date.now(), id: await botInfo().then((b) => b.basicId, () => '') };
    return bot.id;
  };
  api.get('/line', async (_q, res) => {
    const admin = isAdmin();
    res.json({
      secret: admin ? await maskSecret('line_secret') : '', token: admin ? await maskSecret('line_token') : '', botId: await botId(), ready: !!(await getSecret('line_secret')) && !!(await getSecret('line_token')),
      linked: (await one<{ n: number }>('SELECT count(*)::int AS n FROM line_users WHERE account_id = $1', [uid()]))!.n, webhookPath: '/api/line/webhook',
    });
  });
  api.post('/line/code', async (_q, res) => { res.json({ code: await newLinkCode() }); });
  api.post('/line/test', adminOnly, async (_q, res) => {
    try { res.json({ ok: true, ...(await botInfo()) }); } catch (e: any) { res.json({ ok: false, error: e.message }); }
  });
  api.delete('/line/users', async (_q, res) => { await query('DELETE FROM line_users WHERE account_id = $1', [uid()]); res.status(204).end(); });

  api.use((_q, res) => { res.status(404).json({ error: '找不到這個 API' }); });
  app.use('/api', api);

  const dist = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist, { setHeaders: (res, p) => { if (p.endsWith('sw.js')) res.setHeader('cache-control', 'no-store'); // Cloudflare 會改寫 no-cache 的 .js
      else if (/(index\.html|\.webmanifest)$/.test(p)) res.setHeader('cache-control', 'no-cache'); } }));
    app.get('/{*path}', (_q, res) => { res.sendFile('index.html', { root: dist }); });
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const status = err instanceof HttpError ? err.status : err.status ?? (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
    if (status >= 500 && !(err instanceof HttpError)) console.error(err);
    res.status(status).json({ error: err instanceof HttpError ? err.message : status === 413 ? '內容太大' : status < 500 ? '請求格式不正確' : '伺服器發生錯誤' });
  });
  return app;
}
