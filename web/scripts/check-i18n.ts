// 檢查介面文字與後端錯誤訊息是否都有翻譯，且代入的參數一致
import { readFileSync, readdirSync } from 'node:fs';
import { DICT, SERVER } from '../src/dict.ts';

const read = (dir: string) => readdirSync(new URL(dir, import.meta.url)).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(new URL(dir + f, import.meta.url), 'utf8')).join('\n');
const problems: string[] = [];
const client = read('../src/').replace(readFileSync(new URL('../src/dict.ts', import.meta.url), 'utf8'), '') + read('../src/pages/');
for (const m of client.matchAll(/\btr\('((?:[^'\\]|\\.)*)'/g)) if (!DICT[m[1]] && !SERVER[m[1]]) problems.push('缺少翻譯：' + m[1]);
const server = read('../../server/src/');
for (const m of server.matchAll(/(?:new (?:Http)?Error\((?:\d+, )?|error: )(['`])((?:(?!\1)[\s\S])*?[\u3400-\u9fff](?:(?!\1)[\s\S])*?)\1/g)) {
  let i = 0;
  const key = m[2].replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, () => `{${i++}}`);
  if (!SERVER[key]) problems.push('後端訊息缺少翻譯：' + key);
}
const params = (s: string) => [...new Set([...s.matchAll(/\{(\d)/g)].map((m) => m[1]))].sort().join();
for (const [zh, pair] of Object.entries({ ...DICT, ...SERVER })) for (const v of pair) if (!v || params(v) !== params(zh)) problems.push(`參數不一致：${zh} → ${v}`);
if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
console.log(`翻譯完整：${Object.keys(DICT).length + Object.keys(SERVER).length} 則`);
