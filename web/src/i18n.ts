import { DICT, SERVER } from './dict.ts';

export const LANGS = { 'zh-Hant': '繁體中文', en: 'English', ja: '日本語' } as const;
export type Lang = keyof typeof LANGS;

function detect(): Lang {
  if (typeof window === 'undefined') return 'zh-Hant';
  const saved = localStorage.getItem('lang');
  if (saved && Object.hasOwn(LANGS, saved)) return saved as Lang;
  for (const l of navigator.languages) {
    if (l.startsWith('zh')) return 'zh-Hant';
    if (l.startsWith('ja')) return 'ja';
    if (l.startsWith('en')) return 'en';
  }
  return 'zh-Hant';
}
export const lang = detect();
export const locale = { 'zh-Hant': 'zh-TW', en: 'en-US', ja: 'ja-JP' }[lang];

/** 重新載入頁面來套用，這樣模組層級的文字也會一起換 */
export function setLang(l: Lang) { localStorage.setItem('lang', l); location.reload(); }

/** {0} 代入參數；{0|card|cards} 依數量選單複數 */
export const fill = (s: string, args: unknown[]) => s
  .replace(/\{(\d)\|([^|}]*)\|([^}]*)\}/g, (_, i, one, many) => (Number(args[i]) === 1 ? one : many))
  .replace(/\{(\d)\}/g, (_, i) => String(args[i] ?? ''));

/** 以中文原文當鍵；字典沒有的（例如自訂的範本名稱）就原樣顯示；同字不同譯時在鍵後面加 #nav */
export function tr(zh: string, ...args: unknown[]): string {
  const hit = lang === 'zh-Hant' ? undefined : (DICT[zh] ?? SERVER[zh])?.[lang === 'en' ? 0 : 1];
  return fill(hit ?? zh.replace(/#nav$/, ''), args);
}

const patterns = Object.keys(SERVER).filter((k) => k.includes('{0}')).map((k) => ({
  key: k, re: new RegExp('^' + k.replace(/[.*+?^$()[\]\\|]/g, '\\$&').replace(/\{\d\}/g, '([\\s\\S]*)') + '$'),
}));
/** 後端一律回傳中文訊息，在這裡換成介面語言 */
export function serverText(msg = ''): string {
  if (lang === 'zh-Hant' || Object.hasOwn(SERVER, msg)) return tr(msg);
  for (const { key, re } of patterns) { const m = msg.match(re); if (m) return tr(key, ...m.slice(1).map((x) => serverText(x))); }
  return msg;
}

if (typeof document !== 'undefined') { document.documentElement.lang = lang; }
