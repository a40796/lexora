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
/** 依文字的書寫系統從學習語言中挑一個；同時符合多個時（例如只有漢字）以目前的語言優先。 */
export const detectLanguage = (text: string, languages: string[], current: string) =>
  [current, ...languages].find((l) => fits(text, l)) ?? current;
