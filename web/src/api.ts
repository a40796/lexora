import { locale, serverText, tr } from './i18n.ts';
export type FieldType = 'text' | 'longtext' | 'phonetic' | 'examples' | 'tags' | 'list' | 'image';
export interface Field { key: string; name: string; type: FieldType; ai: boolean; title?: boolean }
export interface Template { id: number; name: string; language: string | null; kind: 'word' | 'sentence'; fields: Field[]; ai_prompt: string }
export interface Example { text: string; translation: string }
export interface Note {
  id: number; template_id: number; title: string; language: string; data: Record<string, any>; tags: string[]; source: 'web' | 'line';
  ai_provider: ProviderId | null; ai_model: string | null; reps: number; mistakes: number; mastery: number; due_at: string; created_at: string;
}
export interface WordHit { word: string; language: string; reading: string; meaning: string; note: string }
export interface WordGloss { word: string; reading: string; meaning: string; note: string }
export interface Tags { tags: { name: string; n: number }[]; months: { month: string; n: number }[]; recent: { today: number; yesterday: number; week: number } }
export type Rating = 'again' | 'hard' | 'good' | 'easy';
export type ReviewCard = Note & { previews: Record<Rating, string> };
export type ProviderId = 'kotonoha' | 'gemma' | 'gemini' | 'openai' | 'claude' | 'ollama' | 'custom';
export type Task = 'explain' | 'quiz' | 'correct' | 'chat';
export interface Settings {
  ai: { default: ProviderId; models: Record<ProviderId, string>; baseUrls: { kotonoha: string; ollama: string; custom: string }; username: string; tasks: Partial<Record<Task, ProviderId>>; fallback: ProviderId | null };
  general: { displayName: string; language: string; languages: string[]; stt: 'browser' | 'openai'; reminderEnabled: boolean; reminderTime: string };
  providers: { id: ProviderId; configured: boolean; key: string }[];
  user: User; usage: { used: number; limit: number | null };
}
export interface User { id: number; email: string; name: string; role: 'admin' | 'user'; created_at: string }
export type Registration = 'closed' | 'invite' | 'open';
export interface Session { user: User | null; setup: boolean; needsKey: boolean; registration: Registration }
export interface Admin {
  site: { registration: Registration; dailyAiLimit: number };
  users: (User & { disabled: boolean; notes: number; ai_today: number; last_active: string | null })[];
  invites: { id: number; expires_at: string; created_at: string }[];
}
export interface Stats {
  growth: { day: string; total: number }[]; activity: { day: string; n: number }[]; mastery: { mastery: number; n: number }[];
  mistakes: { id: number; title: string; mistakes: number }[]; skills: { kind: string; n: number; score: number | null }[];
  totals: { notes: number; due: number; fresh: number; weak: number; done_today: number }; today: string; streak: number; longest: number;
}
export interface DiffPart { word: string; status: 'ok' | 'wrong' | 'missing' | 'extra'; heard?: string }

export const PROVIDERS: Record<ProviderId, { name: string; sub: string }> = {
  kotonoha: { name: tr('自架 Gemma'), sub: 'kotonoha' },
  gemma: { name: tr('Gemma 雲端'), sub: 'Google AI Studio' },
  gemini: { name: 'Gemini', sub: 'Google AI Studio' },
  openai: { name: 'OpenAI', sub: tr('GPT 系列') },
  claude: { name: 'Claude', sub: 'Anthropic' },
  ollama: { name: 'Ollama', sub: tr('自己的電腦或伺服器') },
  custom: { name: tr('自訂服務'), sub: tr('OpenAI 相容 API 網址') },
};
/** 選單裡的常用語言；其他語言可以用代碼追加 */
export const LANGUAGES: Record<string, string> = {
  'en-US': tr('英文（美式）'), 'en-GB': tr('英文（英式）'), 'ja-JP': tr('日文'), 'zh-TW': tr('中文（繁體）'), 'zh-CN': tr('中文（簡體）'), 'zh-HK': tr('粵語'), 'ko-KR': tr('韓文'), 'fr-FR': tr('法文'), 'de-DE': tr('德文'), 'es-ES': tr('西班牙文'), 'it-IT': tr('義大利文'),
  'pt-BR': tr('葡萄牙文'), 'ru-RU': tr('俄文'), 'th-TH': tr('泰文'), 'vi-VN': tr('越南文'), 'id-ID': tr('印尼文'),
};
export function langName(code: string) {
  try { return LANGUAGES[code] ?? new Intl.DisplayNames(locale, { type: 'language' }).of(code) ?? code; } catch { return code; }
}

export class OfflineError extends Error {}
/** 清掉這台裝置上存的個人資料，換人登入時不會看到上一個人的筆記 */
export async function forget() {
  localStorage.removeItem('settings');
  if ('caches' in window) await caches.delete('api');
}

async function readStream(res: Response, onPartial: (p: any) => void) {
  const reader = res.body!.getReader(), decoder = new TextDecoder();
  const broken = () => new OfflineError(tr('連線中斷，請重新整理看看結果'));
  for (let buf = '';;) {
    const { done, value } = await reader.read().catch(() => { throw broken(); });
    if (done) throw broken();
    const events = (buf + decoder.decode(value, { stream: true })).split('\n\n');
    buf = events.pop()!;
    for (const e of events) {
      const j = JSON.parse(e.slice(6));
      if (j.error) throw new Error(serverText(j.error));
      if (j.done) return j.done;
      onPartial(j.partial);
    }
  }
}
/** 給 onPartial 時，內容會邊產生邊回報 */
export async function api<T = any>(path: string, method = 'GET', body?: unknown, onPartial?: (p: any) => void): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + path, {
      method,
      headers: { ...(body !== undefined && !(body instanceof FormData) && { 'content-type': 'application/json' }), ...(onPartial && { accept: 'text/event-stream' }) },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch { throw new OfflineError(tr('連不到伺服器，請確認網路或後端是否執行中')); }
  if (res.status === 204) return undefined as T;
  if (onPartial && res.headers.get('content-type')?.includes('event-stream')) return readStream(res, onPartial);
  const json = await res.json().catch(() => null);
  if (json?.login) window.dispatchEvent(new Event('need-login'));
  if (!res.ok) throw new Error((json?.error && serverText(json.error)) ?? tr('伺服器錯誤（{0}）', res.status));
  return json;
}
