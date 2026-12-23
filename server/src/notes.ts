import { insertTemplate, one, query } from './db.ts';
import { isAdmin, uid } from './context.ts';
import { detectLanguage, languageCode, sameLanguage } from './language.ts';
import { HttpError, coerceData, defaultTemplates, type Template } from './templates.ts';
import { explain, type ExplainOptions } from './ai.ts';
import { generalSettings } from './settings.ts';
import { schedule, type Rating } from './srs.ts';

export interface Note {
  id: number; template_id: number; title: string; language: string; data: Record<string, any>; source: 'web' | 'line';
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

/** 一則筆記的內容上限；避免有人把資料庫當硬碟用 */
const checkSize = (data: object) => { if (JSON.stringify(data).length > 60_000) throw new HttpError(413, '內容太大'); };
const MAX_NOTES = 10_000;

export async function createNote(input: { template_id: unknown; language?: unknown; title: unknown; data?: any; source?: 'web' | 'line'; ai?: boolean }) {
  const template = await getTemplate(input.template_id);
  const title = cleanTitle(input.title);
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
    'INSERT INTO notes (user_id, template_id, title, language, data, source, ai_provider, ai_model) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
    [uid(), template.id, title, language, JSON.stringify(data), input.source ?? 'web', ai.provider, ai.model],
  ))!;
}

export async function updateNote(id: unknown, input: { title?: unknown; data?: any; language?: unknown }) {
  const note = await getNote(id);
  const template = await getTemplate(note.template_id);
  const title = input.title === undefined ? note.title : cleanTitle(input.title);
  const language = input.language === undefined ? note.language : languageCode(input.language);
  const data = { ...note.data, ...coerceData(template.fields, input.data ?? {}) };
  checkSize(data);
  return (await one<Note>('UPDATE notes SET title = $2, data = $3, language = $4, updated_at = now() WHERE id = $1 RETURNING *', [note.id, title, JSON.stringify(data), language]))!;
}

const filled = (data: Record<string, any>) => Object.fromEntries(Object.entries(data).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
/** keep：只補空白欄位，使用者自己填的內容優先 */
export async function regenerate(id: unknown, { keep, ...options }: ExplainOptions & { keep?: boolean } = {}) {
  const note = await getNote(id);
  const res = await explain(await getTemplate(note.template_id), note.title, note.language, options);
  // 產生期間筆記可能被編輯過，以最新的內容合併
  const own = keep ? filled((await getNote(id)).data) : {};
  return (await one<Note>(
    'UPDATE notes SET data = data || $2::jsonb, ai_provider = $3, ai_model = $4, updated_at = now() WHERE id = $1 RETURNING *',
    [note.id, JSON.stringify({ ...res.data, ...own }), res.provider, res.model],
  ))!;
}

export async function rate(note: Note, rating: Rating, kind: string, detail: object = {}) {
  const s = schedule(note, rating);
  const updated = await one<Note>(
    'UPDATE notes SET ease=$2, interval_days=$3, reps=$4, mistakes=$5, mastery=$6, due_at=$7 WHERE id=$1 RETURNING *',
    [note.id, s.ease, s.interval_days, s.reps, s.mistakes, s.mastery, s.due_at],
  );
  const score = { again: 0, hard: 50, good: 85, easy: 100 }[rating];
  await logPractice(kind, score, note.id, { rating, ...detail });
  return updated!;
}

export const logPractice = (kind: string, score: number | null, noteId: number | null, detail: object = {}) =>
  query('INSERT INTO practice_log (user_id, note_id, kind, score, detail) VALUES ($1,$2,$3,$4,$5)', [uid(), noteId, kind, score, JSON.stringify(detail)]);

const covers = (t: Template, language: string) => t.kind === 'word' && (!t.language || sameLanguage(t.language, language));
/** 追加的語言若沒有單字範本可用，就補上通用單字範本。 */
export async function ensureTemplates() {
  const { languages } = await generalSettings();
  const list = await query<Template>('SELECT * FROM templates WHERE user_id = $1', [uid()]);
  if (languages.some((l) => !list.some((t) => covers(t, l)))) await insertTemplate(defaultTemplates.find((t) => t.kind === 'word' && !t.language)!);
}

/** LINE 與首頁快速新增：依文字判斷語言，再依內容長短挑單字或句型範本。 */
export async function pickTemplate(text: string) {
  const g = await generalSettings();
  const language = detectLanguage(text, g.languages, g.language);
  const sentence = /[.!?。！？]$/.test(text.trim()) || text.trim().split(/\s+/).length > 3 || (/[\p{sc=Han}\p{sc=Hiragana}]/u.test(text) && text.trim().length > 8);
  const list = await query<Template>('SELECT * FROM templates WHERE user_id = $1 ORDER BY position, id', [uid()]);
  const kind = sentence ? 'sentence' : 'word';
  const t = list.find((x) => x.kind === kind && x.language && sameLanguage(x.language, language)) ?? list.find((x) => x.kind === kind && !x.language) ?? list[0];
  if (!t) throw new HttpError(409, '還沒有任何筆記範本');
  return { template_id: t.id, language };
}
