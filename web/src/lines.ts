const OPEN = '「『（(【《〈“', CLOSE = '」』）)】》〉”', END = '。！？；';
/** 括號與引號外才斷開；at 回傳 true 表示在這個字後面斷 */
function cut(text: string, at: (ch: string, next: string, prev: string) => boolean) {
  const out = [''], chars = [...text];
  let depth = 0;
  chars.forEach((ch, i) => {
    out[out.length - 1] += ch;
    if (OPEN.includes(ch)) depth++;
    else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
    if (!depth && at(ch, chars[i + 1] ?? '', chars[i - 1] ?? '')) out.push('');
  });
  return out.map((t) => t.trim()).filter(Boolean);
}
/** 「unlock the door（開門鎖）」或「planet＝行星」這種一個詞配一個意思的項目 */
const isItem = (t: string) => /＝/.test(t) || /^[^，。（]+（[^）]+）[。；]?$/.test(t);

/** 把擠成一段的說明拆成一行一行：有換行就照換行；沒有的話在句尾斷開，並把頓號隔開的詞彙清單逐項拆開 */
export function textLines(text: string): string[] {
  const own = text.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  if (own.length > 1) return own;
  // 句尾後面緊接括號時（補充或翻譯）留在同一行；「（…。）」後面若還有字就換行
  const sentences = cut(own[0] ?? '', (ch, next, prev) => (END.includes(ch) && !(END + OPEN + CLOSE).includes(next || ' ')) || ('）)'.includes(ch) && END.includes(prev) && !END.includes(next)));
  return sentences.flatMap((s) => {
    const items = cut(s, (ch) => ch === '、').map((t) => t.replace(/、$/, ''));
    return items.length > 1 && items.every(isItem) ? items : [s];
  }).map((t) => (t.includes('＝') ? t.replace(/[。；]$/, '') : t.replace(/；$/, '')));
}
