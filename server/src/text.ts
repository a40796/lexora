/** 去掉標點與大小寫後切成詞；中日文與泰文等沒有空白，改用逐字比對。 */
export function tokens(s: string) {
  const clean = s.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}\p{M}'\s]/gu, ' ');
  return clean.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]|[\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]\p{M}*|[^\s\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]+/gu) ?? [];
}

export type DiffPart = { word: string; status: 'ok' | 'wrong' | 'missing' | 'extra'; heard?: string };

/** 換字成本；拼得越像越便宜，讓「拼錯」對到正確的那個字，而不是隔壁的字 */
function cost(x: string, y: string) {
  if (x === y) return 0;
  let same = 0;
  while (same < x.length && x[same] === y[same]) same++;
  return 1 - (0.5 * same) / Math.max(x.length, y.length);
}

/** 以最小編輯距離對齊「答案」與「作答」。 */
export function compare(expected: string, actual: string) {
  const a = tokens(expected), b = tokens(actual);
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j - 1] + cost(a[i - 1], b[j - 1]), d[i - 1][j] + 1, d[i][j - 1] + 1);
  const parts: DiffPart[] = [];
  let i = a.length, j = b.length;
  while (i || j) {
    if (i && j && d[i][j] === d[i - 1][j - 1] + cost(a[i - 1], b[j - 1])) {
      i--; j--;
      parts.push(a[i] === b[j] ? { word: a[i], status: 'ok' } : { word: a[i], status: 'wrong', heard: b[j] });
    } else if (i && d[i][j] === d[i - 1][j] + 1) parts.push({ word: a[--i], status: 'missing' });
    else parts.push({ word: b[--j], status: 'extra' });
  }
  parts.reverse();
  const score = a.length ? Math.max(0, Math.round((1 - parts.filter((p) => p.status !== 'ok').length / a.length) * 100)) : 0;
  return { score, parts };
}
