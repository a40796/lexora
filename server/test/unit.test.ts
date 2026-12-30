import test from 'node:test';
import assert from 'node:assert/strict';
import { masteryOf, previews, schedule, trained } from '../src/srs.ts';
import { compare } from '../src/text.ts';
import { parseJson, partialJson } from '../src/ai.ts';
import { candidateLanguages, languageCode } from '../src/language.ts';
import { coerceValue, parseTemplateInput } from '../src/templates.ts';
import { textLines } from '../../web/src/lines.ts';
import { again, cloze, isRight, plan } from '../../web/src/train.ts';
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
test('記憶訓練：答錯過的兩天後再考，沒答錯照記得', () => {
  const old = { ease: 2.5, interval_days: 30, reps: 6, mistakes: 1 };
  assert.equal(trained(old, false).interval_days, 75);
  const t = trained(old, true);
  assert.deepEqual([t.interval_days, t.reps, t.mistakes], [2, 7, 2]); assert.ok(t.ease < old.ease);
});
test('記憶訓練：分組出題、答錯重排、挖空與對答案', () => {
  const notes = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, title: i === 1 ? 'x'.repeat(31) : 'w' }));
  const steps = plan(notes, (a) => a), show = (l: typeof steps) => l.map((s) => s.kind[0] + s.id).join(' ');
  assert.equal(show(steps), 's1 s2 s3 s4 s5 r1 r2 r3 r4 r5 w1 w3 w4 w5 s6 r6 w6');
  assert.equal(show(again(steps, 5)).slice(15, 36), 'r1 r2 r3 r4 r1 r5 w1 ');
  assert.equal(show(again(steps, steps.length - 1)).slice(-5), 'w6 w6');
  const ex = [{ text: 'Unlocked doors.', translation: '' }, { text: 'Please Lock the door.', translation: '請鎖門' }];
  assert.deepEqual(cloze('lock', ex), { before: 'Please ', after: ' the door.', translation: '請鎖門' });
  assert.equal(cloze('give up', [{ text: 'He gave up.', translation: '' }]), undefined);
  assert.equal(cloze('a.b', [{ text: 'axb c', translation: '' }]), undefined);
  assert.equal(cloze('猫', [{ text: '黒猫です。', translation: '' }])?.before, '黒');
  const ja = { title: '諦める', language: 'ja-JP', data: { phonetic: 'あきらめる' } };
  assert.ok(isRight('あきらめる', ja) && isRight(' 諦める。', ja) && !isRight('諦め', ja));
  assert.ok(isRight('Give  Up', { title: 'give up', language: 'en-US', data: {} }) && !isRight('', { title: 'x', language: 'en-US', data: {} }));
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
  const d = (t: string, cur = 'en-US') => candidateLanguages(t, langs, cur)[0];
  assert.equal(d('resilient', 'ja-JP'), 'en-US');
  assert.equal(d('食べる'), 'ja-JP');
  assert.equal(d('一絲不苟', 'zh-TW'), 'zh-TW');
  assert.equal(d('一絲不苟', 'ja-JP'), 'ja-JP');
  assert.deepEqual(candidateLanguages('蒸蛋', langs, 'en-US'), ['ja-JP', 'zh-TW']);
  assert.deepEqual(candidateLanguages('食べる', langs, 'en-US'), ['ja-JP']);
  // 沒有加入學習語言的文字
  assert.deepEqual(candidateLanguages('안녕', ['en-US'], 'en-US'), ['ko-KR']);
  assert.deepEqual(candidateLanguages('привет', ['en-US'], 'en-US'), ['ru-RU']);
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

test('用法說明拆成一行一行', () => {
  assert.deepEqual(textLines('自己\n換行。不再拆'), ['自己', '換行。不再拆']);
  assert.deepEqual(textLines('這是口語說法。'), ['這是口語說法。']);
  assert.deepEqual(textLines('make a deposit＝存錢、付訂金。security deposit＝押金（租屋常用。日：敷金）。例：I paid a deposit.（我付了訂金。）'),
    ['make a deposit＝存錢、付訂金', 'security deposit＝押金（租屋常用。日：敷金）', '例：I paid a deposit.（我付了訂金。）']);
  assert.deepEqual(textLines('Go away!＝走開！（很不客氣）。比 Leave me alone（別煩我）更直接。'), ['Go away!＝走開！（很不客氣）', '比 Leave me alone（別煩我）更直接。']);
  assert.deepEqual(textLines('planet＝行星、moon＝衛星。例：Earth is a planet.（地球是行星。）solar 是「太陽的」，另有 solar power（太陽能）、solar panel（太陽能板）。'),
    ['planet＝行星', 'moon＝衛星', '例：Earth is a planet.（地球是行星。）', 'solar 是「太陽的」，另有 solar power（太陽能）、solar panel（太陽能板）。']);
  assert.deepEqual(textLines('unlock the door（開門鎖）、unlock your phone（解鎖手機）。Unlock 是解除鎖定。'), ['unlock the door（開門鎖）', 'unlock your phone（解鎖手機）。', 'Unlock 是解除鎖定。']);
  assert.deepEqual(textLines('save up＝攢到、存到；savings goal＝儲蓄目標'), ['save up＝攢到、存到', 'savings goal＝儲蓄目標']);
});
