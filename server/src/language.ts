import { HttpError } from './templates.ts';

export function languageCode(v: unknown) {
  const code = String(v ?? '').trim();
  if (/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(code)) try { return Intl.getCanonicalLocales(code)[0]; } catch { /* 格式不合，往下回報 */ }
  throw new HttpError(400, '語言代碼不正確，例如 en-US、ja-JP');
}
export const sameLanguage = (a: string, b: string) => a.split('-')[0] === b.split('-')[0];
const names = new Intl.DisplayNames('zh-TW', { type: 'language' });
/** 給 AI 看的語言名稱，例如「日文（日本）(ja-JP)」 */
export const languageName = (code: string) => `${names.of(code)} (${code})`;

const EAST_ASIAN = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
function fits(text: string, code: string) {
  const script = new Intl.Locale(code).maximize().script ?? '';
  if (script === 'Jpan') return EAST_ASIAN.test(text) && !/\p{sc=Hangul}/u.test(text);
  if (script === 'Kore') return /\p{sc=Hangul}/u.test(text);
  if (/^Han[ts]$/.test(script)) return /\p{sc=Han}/u.test(text) && !/[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u.test(text);
  try { return !EAST_ASIAN.test(text) && new RegExp(`\\p{sc=${script}}`, 'u').test(text); } catch { return false; }
}
const SCRIPTS = ['Hiragana', 'Katakana', 'Hangul', 'Han', 'Thai', 'Cyrillic', 'Greek', 'Arabic', 'Hebrew', 'Devanagari', 'Latin'];
const CODES: Record<string, string> = { Hiragana: 'ja-JP', Katakana: 'ja-JP', Hangul: 'ko-KR', Han: 'zh-TW', Thai: 'th-TH', Cyrillic: 'ru-RU', Greek: 'el-GR', Arabic: 'ar-SA', Hebrew: 'he-IL', Devanagari: 'hi-IN', Latin: 'en-US' };
/** 依書寫系統列出可能的語言，學習語言優先；都不符合時（例如沒有學韓文卻輸入韓文）用該文字最常見的語言。 */
export function candidateLanguages(text: string, languages: string[], current: string) {
  const found = [...new Set([current, ...languages])].filter((l) => fits(text, l));
  if (found.length) return found;
  const script = SCRIPTS.find((s) => new RegExp(`\\p{sc=${s}}`, 'u').test(text));
  return [script ? CODES[script] : current];
}
