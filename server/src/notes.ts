import { insertTemplate, one, query } from './db.ts';
import { isAdmin, uid } from './context.ts';
import { candidateLanguages, languageCode, sameLanguage } from './language.ts';
import { HttpError, coerceData, defaultTemplates, type Template } from './templates.ts';
import { explain, identifyLanguage, type ExplainOptions } from './ai.ts';
import { generalSettings } from './settings.ts';
import { schedule, trained, type Rating } from './srs.ts';
import { env } from './env.ts';

export interface Note {
  id: number; template_id: number; title: string; language: string; data: Record<string, any>; tags: string[]; source: 'web' | 'line';
  ai_provider: string | null; ai_model: string | null; ease: number; interval_days: number; reps: number; mistakes: number;
  mastery: number; due_at: string; created_at: string; updated_at: string;
}

export const getTemplate = async (id: unknown) => {
  const t = Number.isInteger(Number(id)) ? await one<Template>('SELECT * FROM templates WHERE id = $1 AND user_id = $2', [Number(id), uid()]) : undefined;
  if (!t) throw new HttpError(404, '找不到這個範本');
  return t;
};
export const getNote = async (id: unknown) => {
  const n = Number.isInteger(Number(id)) ? await one<Note>('SELECT * FROM notes WHERE id = $1 AND user_id = $2', [Number(id), uid()]) : undefined;
  if (!n) throw new HttpError(404, '找不到這則筆記');
  return n;
};

const cleanTitle = (v: unknown) => {
  const t = String(v ?? '').trim();
  if (!t) throw new HttpError(400, '請輸入單字或句子');
  if (t.length > 500) throw new HttpError(400, '內容太長，請控制在 500 字以內');
  return t;
};

/** 去掉開頭的 #、空白與重複（不分大小寫） */
export function cleanTags(v: unknown): string[] {
  if (!Array.isArray(v)) throw new HttpError(400, '標籤格式不正確');
  const out = new Map<string, string>();
  for (const x of v) {
    const t = String(x ?? '').normalize('NFKC').replace(/^[#\s]+/, '').replace(/\s+/g, ' ').trim();
    if (t.length > 30) throw new HttpError(400, '標籤太長，請控制在 30 字以內');
    if (t && !out.has(t.toLowerCase())) out.set(t.toLowerCase(), t);
  }
  if (out.size > 20) throw new HttpError(400, '一則筆記最多 20 個標籤');
  return [...out.values()];
}

/** 時間標籤：today、yesterday、week（近 7 天）、YYYY-MM、YYYY-MM-DD，依加入日期篩選。day 是已換成當地時區的日期欄位 */
export function whenSql(when: string, day: string, today: string) {
  if (when === 'today') return `${day} = ${today}`;
  if (when === 'yesterday') return `${day} = ${today} - 1`;
  if (when === 'week') return `${day} > ${today} - 7`;
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(when)) return `to_char(${day}, 'YYYY-MM') = '${when}'`;
  if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(when)) return `to_char(${day}, 'YYYY-MM-DD') = '${when}'`;
  throw new HttpError(400, '時間格式不正確');
}

/** 筆記本上方的標籤：自己建立的，以及依加入日期算出的時間標籤 */
export async function listTags() {
  const local = `(created_at AT TIME ZONE $2)::date`, today = `(now() AT TIME ZONE $2)::date`;
  const [tags, months, recent] = await Promise.all([
    query<{ name: string; n: number }>('SELECT t AS name, count(*)::int AS n FROM notes, unnest(tags) t WHERE user_id = $1 GROUP BY t ORDER BY n DESC, t', [uid()]),
    query<{ month: string; n: number }>(`SELECT to_char(${local}, 'YYYY-MM') AS month, count(*)::int AS n FROM notes WHERE user_id = $1 GROUP BY 1 ORDER BY 1 DESC LIMIT 24`, [uid(), env.timeZone]),
    one<{ today: number; yesterday: number; week: number }>(`SELECT ${['today', 'yesterday', 'week'].map((w) => `count(*) FILTER (WHERE ${whenSql(w, local, today)})::int AS ${w}`).join(', ')} FROM notes WHERE user_id = $1`, [uid(), env.timeZone]),
  ]);
  return { tags, months, recent: recent! };
}

/** 一則筆記的內容上限；避免有人把資料庫當硬碟用 */
const checkSize = (data: object) => { if (JSON.stringify(data).length > 60_000) throw new HttpError(413, '內容太大'); };
const MAX_NOTES = 10_000;

export async function createNote(input: { template_id: unknown; language?: unknown; title: unknown; data?: any; tags?: unknown; source?: 'web' | 'line'; ai?: boolean }) {
  const template = await getTemplate(input.template_id);
  const title = cleanTitle(input.title);
  const tags = input.tags === undefined ? [] : cleanTags(input.tags);
  const language = input.language !== undefined ? languageCode(input.language) : template.language ?? (await generalSettings()).language;
  let data = coerceData(template.fields, input.data ?? {});
  checkSize(data);
  if (!isAdmin() && (await one<{ n: number }>('SELECT count(*)::int AS n FROM notes WHERE user_id = $1', [uid()]))!.n >= MAX_NOTES) throw new HttpError(409, '筆記數量已達上限');
  let ai: { provider: string | null; model: string | null } = { provider: null, model: null };
  if (input.ai) {
    const res = await explain(template, title, language);
    // 使用者自己填的內容優先於 AI
    const own = filled(data);
    data = { ...data, ...res.data, ...own };
    ai = res;
  }
  return (await one<Note>(
    'INSERT INTO notes (user_id, template_id, title, language, data, source, ai_provider, ai_model, tags) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
    [uid(), template.id, title, language, JSON.stringify(data), input.source ?? 'web', ai.provider, ai.model, tags],
  ))!;
}

export async function updateNote(id: unknown, input: { title?: unknown; data?: any; language?: unknown; tags?: unknown }) {
  const note = await getNote(id);
  const template = await getTemplate(note.template_id);
  const title = input.title === undefined ? note.title : cleanTitle(input.title);
  const language = input.language === undefined ? note.language : languageCode(input.language);
  const data = { ...note.data, ...coerceData(template.fields, input.data ?? {}) };
  checkSize(data);
  const tags = input.tags === undefined ? note.tags : cleanTags(input.tags);
  return (await one<Note>('UPDATE notes SET title = $2, data = $3, language = $4, tags = $5, updated_at = now() WHERE id = $1 RETURNING *', [note.id, title, JSON.stringify(data), language, tags]))!;
}

const filled = (data: Record<string, any>) => Object.fromEntries(Object.entries(data).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
/** keep：只補空白欄位，使用者自己填的內容優先 */
export async function regenerate(id: unknown, { keep, language: to, ...options }: ExplainOptions & { keep?: boolean; language?: unknown } = {}) {
  const note = await getNote(id);
  const language = to === undefined ? note.language : languageCode(to);
  let template = await getTemplate(note.template_id);
  // 改語言時，原本的範本若是別的語言專用就換一個
  if (template.language && !sameLanguage(template.language, language)) template = findTemplate(await templates(), template.kind, language) ?? template;
  const res = await explain(template, note.title, language, options);
  // 產生期間筆記可能被編輯過，以最新的內容合併
  const own = keep ? filled((await getNote(id)).data) : {};
  return (await one<Note>(
    'UPDATE notes SET data = data || $2::jsonb, ai_provider = $3, ai_model = $4, language = $5, template_id = $6, updated_at = now() WHERE id = $1 RETURNING *',
    [note.id, JSON.stringify({ ...res.data, ...own }), res.provider, res.model, language, template.id],
  ))!;
}

const saveSchedule = (id: number, s: ReturnType<typeof schedule>) => one<Note>(
  'UPDATE notes SET ease=$2, interval_days=$3, reps=$4, mistakes=$5, mastery=$6, due_at=$7 WHERE id=$1 RETURNING *',
  [id, s.ease, s.interval_days, s.reps, s.mistakes, s.mastery, s.due_at],
);
/** 還沒到期就提前練、又全部答對時不動排程，免得多練幾次反而很久以後才再出現 */
export async function train(note: Note, missed: boolean) {
  const early = new Date(note.due_at).getTime() > Date.now();
  const updated = early && !missed ? note : (await saveSchedule(note.id, trained(note, missed)))!;
  await logPractice('flashcard', missed ? 50 : 100, note.id, { mode: 'train', missed });
  return updated;
}
export async function rate(note: Note, rating: Rating, kind: string, detail: object = {}) {
  const updated = await saveSchedule(note.id, schedule(note, rating));
  const score = { again: 0, hard: 50, good: 85, easy: 100 }[rating];
  await logPractice(kind, score, note.id, { rating, ...detail });
  return updated!;
}

export const logPractice = (kind: string, score: number | null, noteId: number | null, detail: object = {}) =>
  query('INSERT INTO practice_log (user_id, note_id, kind, score, detail) VALUES ($1,$2,$3,$4,$5)', [uid(), noteId, kind, score, JSON.stringify(detail)]);

const templates = () => query<Template>('SELECT * FROM templates WHERE user_id = $1 ORDER BY position, id', [uid()]);
const findTemplate = (list: Template[], kind: string, language: string) =>
  list.find((x) => x.kind === kind && x.language && sameLanguage(x.language, language)) ?? list.find((x) => x.kind === kind && !x.language);
const covers = (t: Template, language: string) => t.kind === 'word' && (!t.language || sameLanguage(t.language, language));
/** 追加的語言若沒有單字範本可用，就補上通用單字範本。 */
export async function ensureTemplates() {
  const { languages } = await generalSettings();
  const list = await query<Template>('SELECT * FROM templates WHERE user_id = $1', [uid()]);
  if (languages.some((l) => !list.some((t) => covers(t, l)))) await insertTemplate(defaultTemplates.find((t) => t.kind === 'word' && !t.language)!);
}

/** 查過的字直接用原本的筆記，不重複新增 */
export const findNote = (title: string, language?: unknown) => one<Note>(
  'SELECT * FROM notes WHERE user_id = $1 AND lower(title) = lower($2) AND ($3::text IS NULL OR language = $3) ORDER BY id DESC LIMIT 1',
  [uid(), title.trim(), language === undefined ? null : languageCode(language)]);

/** LINE 與首頁查詢：依文字判斷語言（已知時直接用，並當成單字或片語），再依內容長短挑單字或句型範本。 */
export async function pickTemplate(text: string, known?: unknown) {
  const g = await generalSettings();
  const codes = known === undefined ? candidateLanguages(text, g.languages, g.language) : [languageCode(known)];
  const language = (codes.length > 1 && text.trim() && text.length <= 500 ? await identifyLanguage(text.trim(), codes) : undefined) ?? codes[0];
  const sentence = /[.!?。！？]$/.test(text.trim()) || (known === undefined && (text.trim().split(/\s+/).length > 3 || (/[\p{sc=Han}\p{sc=Hiragana}]/u.test(text) && text.trim().length > 8)));
  const list = await templates();
  const t = findTemplate(list, sentence ? 'sentence' : 'word', language) ?? list[0];
  if (!t) throw new HttpError(409, '還沒有任何筆記範本');
  return { template_id: t.id, language };
}
