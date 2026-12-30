import type { Example, Note } from './api.ts';

export type StepKind = 'shadow' | 'recall' | 'write';
export interface Step { id: number; kind: StepKind }

export const shuffle = <T,>(a: T[]) => a.map((v) => [Math.random(), v] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
export const norm = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/[.!?。！？]+$/, '');

/** 太長的句子不要求整句默寫 */
const canWrite = (n: Pick<Note, 'title'>) => n.title.length <= 30;
const GROUP = 5;
/** 五個字一組：先全部跟讀，再打散回想，最後打散默寫。同一個字隔幾題才再出現，比連續練同一個字記得久 */
export function plan(notes: Pick<Note, 'id' | 'title'>[], mix: <T>(a: T[]) => T[] = shuffle): Step[] {
  const out: Step[] = [];
  for (let i = 0; i < notes.length; i += GROUP) {
    const group = notes.slice(i, i + GROUP), step = (kind: StepKind) => (n: Pick<Note, 'id'>): Step => ({ id: n.id, kind });
    out.push(...group.map(step('shadow')), ...mix(group).map(step('recall')), ...mix(group.filter(canWrite)).map(step('write')));
  }
  return out;
}
/** 答錯的題目隔三題再出現一次，直到答對 */
export function again(steps: Step[], at: number): Step[] {
  const next = [...steps];
  next.splice(Math.min(at + 4, steps.length), 0, steps[at]);
  return next;
}

/** 找一句含有這個單字的例句，把單字挖空；活用後找不到原形時回傳 undefined，改成看意思默寫 */
export function cloze(title: string, examples: Example[] = []) {
  const word = title.trim();
  if (!word) return;
  const safe = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(/^[\p{sc=Latin}\p{sc=Cyrillic}\p{sc=Greek}\p{sc=Hangul}]/u.test(word) ? `(?<![\\p{L}])${safe}(?![\\p{L}])` : safe, 'iu');
  for (const e of examples) {
    const m = re.exec(e.text ?? '');
    if (m && m[0].length < e.text.trim().length) return { before: e.text.slice(0, m.index), after: e.text.slice(m.index + m[0].length), translation: e.translation };
  }
}
/** 日文可以只寫假名讀音 */
export const isRight = (text: string, n: Pick<Note, 'title' | 'data' | 'language'>) =>
  norm(text) === norm(n.title) || (/^ja/i.test(n.language) && /^[\p{sc=Hiragana}\p{sc=Katakana}ー]+$/u.test(norm(text)) && norm(text) === norm(String(n.data.phonetic ?? '')));
