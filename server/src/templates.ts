export const FIELD_TYPES = ['text', 'longtext', 'phonetic', 'examples', 'tags', 'list', 'image'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface Field {
  key: string;
  name: string;
  type: FieldType;
  /** 是否由 AI 自動填寫 */
  ai: boolean;
  /** 筆記標題欄位（單字或句子本身），每個範本剛好一個 */
  title?: boolean;
}

export interface Template {
  id: number;
  name: string;
  language: string | null;
  kind: 'word' | 'sentence';
  fields: Field[];
  ai_prompt: string;
  position: number;
}

const f = (key: string, name: string, type: FieldType, ai = true, title = false): Field =>
  title ? { key, name, type, ai: false, title } : { key, name, type, ai };

// key 為 meaning / phonetic / examples 的欄位會被複習、LINE 與聽力功能使用
export const defaultTemplates: Omit<Template, 'id' | 'position'>[] = [
  {
    name: '英文單字', language: 'en-US', kind: 'word',
    ai_prompt: '用繁體中文解釋，口語一點；例句要是生活或職場情境；詞根拆開說明。',
    fields: [
      f('title', '單字', 'text', false, true), f('meaning', '意思', 'text'), f('phonetic', '發音', 'phonetic'),
      f('pos', '詞性', 'text'), f('usage', '用法說明', 'longtext'), f('examples', '例句', 'examples'),
      f('related', '相關字', 'tags'), f('root', '詞根', 'text'), f('mynote', '我的筆記', 'longtext', false),
    ],
  },
  {
    name: '日文漢字', language: 'ja-JP', kind: 'word',
    ai_prompt: '用繁體中文解釋；發音欄寫平假名與重音；例句的漢字後面用括號標假名；和中文意思不同時要特別提醒。',
    fields: [
      f('title', '單字', 'text', false, true), f('meaning', '意思', 'text'), f('phonetic', '讀音', 'phonetic'),
      f('pos', '詞性', 'text'), f('usage', '用法說明', 'longtext'), f('examples', '例句', 'examples'),
      f('related', '相關字', 'tags'), f('mynote', '我的筆記', 'longtext', false),
    ],
  },
  {
    name: '句型', language: null, kind: 'sentence',
    ai_prompt: '用繁體中文解釋整句的意思、使用情境與語氣，並拆解文法重點。',
    fields: [
      f('title', '句子', 'text', false, true), f('meaning', '意思', 'text'), f('usage', '使用情境', 'longtext'),
      f('grammar', '文法重點', 'list'), f('examples', '類似說法', 'examples'), f('mynote', '我的筆記', 'longtext', false),
    ],
  },
  {
    // 沒有專屬範本的語言（中文、韓文、之後追加的語言）都用這個
    name: '通用單字', language: null, kind: 'word',
    ai_prompt: '用繁體中文解釋，口語一點；發音欄寫該語言慣用的音標、注音或羅馬拼音；例句要生活化。',
    fields: [
      f('title', '單字', 'text', false, true), f('meaning', '意思', 'text'), f('phonetic', '發音', 'phonetic'),
      f('pos', '詞性', 'text'), f('usage', '用法說明', 'longtext'), f('examples', '例句', 'examples'),
      f('related', '相關字', 'tags'), f('mynote', '我的筆記', 'longtext', false),
    ],
  },
];

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function parseTemplateInput(body: any): Omit<Template, 'id' | 'position'> {
  const name = String(body?.name ?? '').trim();
  if (!name) throw new HttpError(400, '請輸入範本名稱');
  if (!Array.isArray(body.fields) || body.fields.length > 40) throw new HttpError(400, '欄位格式不正確');
  const seen = new Set<string>();
  const fields: Field[] = body.fields.map((x: any) => {
    const key = String(x?.key ?? '');
    const fieldName = String(x?.name ?? '').trim();
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(key) || seen.has(key)) throw new HttpError(400, '欄位代碼重複或不正確');
    if (!fieldName) throw new HttpError(400, '每個欄位都要有名稱');
    if (!FIELD_TYPES.includes(x.type)) throw new HttpError(400, `不支援的欄位類型：${x.type}`);
    seen.add(key);
    const title = key === 'title';
    // AI 無法產生圖片網址，避免它編造
    return title ? { key, name: fieldName, type: 'text', ai: false, title } : { key, name: fieldName, type: x.type, ai: !!x.ai && x.type !== 'image' };
  });
  if (!seen.has('title')) throw new HttpError(400, '範本必須保留標題欄位');
  return {
    name: name.slice(0, 60),
    language: body.language ? String(body.language) : null,
    kind: body.kind === 'sentence' ? 'sentence' : 'word',
    fields,
    ai_prompt: String(body.ai_prompt ?? '').slice(0, 4000),
  };
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').trim();
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(/\n|、|,|，/) : []);

/** 把使用者或 AI 給的值整理成該欄位類型的固定形狀，不認得的就丟掉。 */
export function coerceValue(type: FieldType, v: unknown): unknown {
  switch (type) {
    case 'examples':
      return (Array.isArray(v) ? v : []).map((e: any) => typeof e === 'string'
        ? { text: e.trim(), translation: '' }
        : { text: str(e?.text), translation: str(e?.translation) }).filter((e) => e.text).slice(0, 20);
    case 'tags':
    case 'list':
      return arr(v).map(str).filter(Boolean).slice(0, 50);
    case 'image': {
      const url = str(v);
      return /^https?:\/\//.test(url) ? url : '';
    }
    default:
      return Array.isArray(v) ? v.map(str).filter(Boolean).join('；') : str(v);
  }
}

export function coerceData(fields: Field[], data: any, only?: (f: Field) => boolean) {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.title || (only && !only(field)) || data?.[field.key] === undefined) continue;
    out[field.key] = coerceValue(field.type, data[field.key]);
  }
  return out;
}
