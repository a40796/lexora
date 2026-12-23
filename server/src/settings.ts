import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from './env.ts';
import { one, query } from './db.ts';
import { HttpError } from './templates.ts';
import { uid } from './context.ts';

export const PROVIDER_IDS = ['kotonoha', 'gemma', 'gemini', 'openai', 'claude', 'ollama', 'custom'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export const TASKS = ['explain', 'quiz', 'correct', 'chat'] as const;
export type Task = (typeof TASKS)[number];

export interface AiSettings {
  default: ProviderId;
  models: Record<ProviderId, string>;
  baseUrls: { kotonoha: string; ollama: string; custom: string };
  /** 自架 Gemma（kotonoha）的帳號；密碼存在加密的金鑰裡 */
  username: string;
  tasks: Partial<Record<Task, ProviderId>>;
  fallback: ProviderId | null;
}
export interface GeneralSettings {
  displayName: string;
  /** 目前正在學的語言 */
  language: string;
  /** 所有學習語言，可自行追加 */
  languages: string[];
  stt: 'browser' | 'openai';
  reminderEnabled: boolean;
  reminderTime: string;
}

const defaults = {
  ai: {
    default: 'gemma',
    models: { kotonoha: 'gemma4:latest', gemma: 'gemma-4-31b-it', gemini: 'gemini-3.8-flash', openai: 'gpt-6-luna', claude: 'claude-sonnet-5-5', ollama: 'gemma3', custom: '' },
    baseUrls: { kotonoha: 'https://ai.kansoapp.org', ollama: '', custom: '' },
    username: '',
    tasks: {},
    fallback: null,
  } as AiSettings,
  general: { displayName: '', language: 'en-US', languages: ['en-US', 'ja-JP', 'zh-TW'], stt: 'browser', reminderEnabled: true, reminderTime: '21:00' } as GeneralSettings,
};

export async function getSetting<T>(key: string): Promise<T | undefined> {
  return (await one<{ value: T }>('SELECT value FROM settings WHERE key = $1', [key]))?.value;
}
export async function setSetting(key: string, value: unknown) {
  await query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [key, JSON.stringify(value)]);
}

export async function aiSettings(): Promise<AiSettings> {
  const s = (await getSetting<Partial<AiSettings>>('ai')) ?? {};
  return { ...defaults.ai, ...s, models: { ...defaults.ai.models, ...s.models }, baseUrls: { ...defaults.ai.baseUrls, ...s.baseUrls } };
}
/** 個人設定跟著帳號走；語音辨識服務是全站設定，由管理者決定 */
export async function generalSettings(): Promise<GeneralSettings> {
  const row = await one<{ settings: Partial<GeneralSettings>; name: string }>('SELECT settings, name FROM users WHERE id = $1', [uid()]);
  const g = { ...defaults.general, ...row?.settings, displayName: row?.name ?? '', stt: (await getSetting<GeneralSettings['stt']>('stt')) ?? defaults.general.stt };
  return g.languages.includes(g.language) ? g : { ...g, languages: [g.language, ...g.languages] };
}
export async function saveGeneral({ displayName, stt: _stt, ...rest }: GeneralSettings) {
  await query('UPDATE users SET name = $2, settings = $3 WHERE id = $1', [uid(), displayName, JSON.stringify(rest)]);
}

export type Registration = 'closed' | 'invite' | 'open';
export interface SiteSettings { registration: Registration; dailyAiLimit: number }
export const siteSettings = async (): Promise<SiteSettings> => ({ registration: 'invite', dailyAiLimit: 50, ...(await getSetting<Partial<SiteSettings>>('site')) });

// ── 金鑰：以 APP_SECRET 加密後存進資料庫，也可以直接寫在 .env ──
export const SECRET_ENV = {
  kotonoha: 'KOTONOHA_PASSWORD',
  gemma: 'GEMMA_API_KEY', gemini: 'GEMINI_API_KEY', openai: 'OPENAI_API_KEY', claude: 'ANTHROPIC_API_KEY', custom: 'CUSTOM_AI_API_KEY',
  line_secret: 'LINE_CHANNEL_SECRET', line_token: 'LINE_CHANNEL_ACCESS_TOKEN',
} as const;
export type SecretId = keyof typeof SECRET_ENV;

const cipherKey = () => {
  if (!env.appSecret) throw new HttpError(500, '尚未設定 APP_SECRET，請先執行 npm run setup');
  return createHash('sha256').update(env.appSecret).digest();
};
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cipherKey(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function decrypt(sealed: string) {
  const b = Buffer.from(sealed, 'base64');
  const d = createDecipheriv('aes-256-gcm', cipherKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export async function getSecret(id: SecretId): Promise<string> {
  const sealed = await getSetting<string>(`secret:${id}`);
  if (sealed) {
    try { return decrypt(sealed); } catch { console.error(`無法解開 ${id} 的金鑰（APP_SECRET 可能已更換），請重新輸入`); }
  }
  return process.env[SECRET_ENV[id]] ?? '';
}
export async function setSecret(id: SecretId, value: string) {
  if (value) await setSetting(`secret:${id}`, encrypt(value));
  else await query('DELETE FROM settings WHERE key = $1', [`secret:${id}`]);
}
/** 只給前端看末四碼 */
export async function maskSecret(id: SecretId) {
  const v = await getSecret(id);
  return v ? `••••••••${v.length > 12 && id !== 'kotonoha' ? v.slice(-4) : ''}` : '';
}
