import test from 'node:test';
import assert from 'node:assert/strict';
import { masteryOf, previews, schedule } from '../src/srs.ts';
import { compare } from '../src/text.ts';
import { parseJson, partialJson } from '../src/ai.ts';
import { detectLanguage, languageCode } from '../src/language.ts';
import { coerceValue, parseTemplateInput } from '../src/templates.ts';
import { streaks } from '../src/stats.ts';

const fresh = { ease: 2.5, interval_days: 0, reps: 0, mistakes: 0 };

test('新卡的間隔與設計稿一致', () => {
  assert.deepEqual(previews(fresh), { again: '1 分', hard: '10 分', good: '2 天', easy: '5 天' });
});
test('連續記得會拉長間隔，忘記會重來', () => {
  const a = schedule(fresh, 'good'), b = schedule(a, 'good');
  assert.equal(a.interval_days, 2);
  assert.equal(b.interval_days, 5);
  const c = schedule(b, 'again');
  assert.ok(c.interval_days < 1 && c.mistakes === 1 && c.mastery === 1 && c.ease < b.ease);
  let s: any = fresh;
  for (let i = 0; i < 30; i++) s = schedule(s, 'easy');
  assert.ok(s.interval_days <= 365 && s.mastery === 5);
  assert.equal(masteryOf(2), 2);
});
test('聽寫比對', () => {
  const r = compare('The train was late, but she stayed calm.', 'the train was late but she staid');
  assert.deepEqual(r.parts.filter((p) => p.status !== 'ok'), [{ word: 'stayed', status: 'wrong', heard: 'staid' }, { word: 'calm', status: 'missing' }]);
  assert.equal(r.score, 75);
  assert.equal(compare('今日は暑い', '今日は寒い').score, 80);
  assert.equal(compare('resilient', '').score, 0);
});
test('從 AI 回覆取出 JSON', () => {
  assert.deepEqual(parseJson('好的 {註}：\n```json\n{"a":"}\\"","b":{"c":1}}\n```'), { a: '}"', b: { c: 1 } });
  assert.throws(() => parseJson('沒有'));
});
test('欄位整理與範本驗證', () => {
  assert.deepEqual(coerceValue('examples', ['Hi', { text: 'Yo', translation: '嗨' }, { x: 1 }]), [{ text: 'Hi', translation: '' }, { text: 'Yo', translation: '嗨' }]);
  assert.deepEqual(coerceValue('tags', 'a、b, c'), ['a', 'b', 'c']);
  assert.equal(coerceValue('image', 'javascript:alert(1)'), '');
  assert.throws(() => parseTemplateInput({ name: 'x', fields: [{ key: 'meaning', name: '意思', type: 'text' }] }), /標題/);
});
test('連續天數', () => {
  assert.deepEqual(streaks(['2026-12-18', '2026-12-20', '2026-12-21'], '2026-12-22'), { streak: 2, longest: 2 });
  assert.deepEqual(streaks(['2026-12-18'], '2026-12-22'), { streak: 0, longest: 1 });
  assert.deepEqual(streaks([], '2026-12-22'), { streak: 0, longest: 0 });
});

test('依文字判斷學習語言', () => {
  const langs = ['en-US', 'ja-JP', 'zh-TW', 'ko-KR', 'th-TH'];
  const d = (t: string, cur = 'en-US') => detectLanguage(t, langs, cur);
  assert.equal(d('resilient', 'ja-JP'), 'en-US');
  assert.equal(d('食べる'), 'ja-JP');
  assert.equal(d('一絲不苟', 'zh-TW'), 'zh-TW');
  assert.equal(d('一絲不苟', 'ja-JP'), 'ja-JP');
  assert.equal(d('안녕하세요'), 'ko-KR');
  assert.equal(d('สวัสดี'), 'th-TH');
  assert.equal(d('123', 'ko-KR'), 'ko-KR');
  assert.equal(languageCode(' nl-nl '), 'nl-NL');
  assert.throws(() => languageCode('荷蘭文'));
  assert.equal(compare('สวัสดีครับ', 'สวัสดีครับ').score, 100);
  assert.ok(compare('สวัสดีครับ', 'สวัสดีคะ').score > 50);
});

test('還沒寫完的 JSON 也能先顯示', () => {
  const full = '```json\n{"a":"x\\"y","b":[{"t":"中文"},{"t":"z"}],"c":null}\n```';
  let last: any;
  for (let i = 0; i <= full.length; i++) { const j = partialJson(full.slice(0, i)); if (j) last = j; }
  assert.deepEqual(last, { a: 'x"y', b: [{ t: '中文' }, { t: 'z' }], c: null });
  assert.deepEqual(partialJson('{"a":"hel'), { a: 'hel' });
  assert.deepEqual(partialJson('{"a":"x\\'), { a: 'x' });
  assert.deepEqual(partialJson('{"a":"x",'), { a: 'x' });
  assert.equal(partialJson('{"a":"x","b"'), undefined);
});
