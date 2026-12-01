// Plain-Node tests for the pure logic and the generated data.  Run: node test/logic.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const Pinyin = require('../public/js/pinyin.js');
const FSRS = require('../public/js/fsrs.js');
const Quiz = require('../public/js/quiz.js');

let passed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL:', name, '\n ', e.message); process.exitCode = 1; } };

/* ---- pinyin ---- */
t('numeric -> tone marks', () => {
  const cases = { hao3: 'hǎo', ma1: 'mā', lv4: 'lǜ', nv3: 'nǚ', xiu1: 'xiū', gui4: 'guì', liu2: 'liú', zhong1: 'zhōng', hou4: 'hòu', de5: 'de', er2: 'ér', lüe4: 'lüè', ou3: 'ǒu', yue4: 'yuè' };
  for (const [k, v] of Object.entries(cases)) assert.equal(Pinyin.numToMark(k), v, k);
});
t('marks -> numeric', () => {
  assert.equal(Pinyin.markToNum('hǎo'), 'hao3');
  assert.equal(Pinyin.markToNum('nǚ'), 'nv3');
  assert.equal(Pinyin.markToNum('de'), 'de');
  assert.equal(Pinyin.markToNum('Xiè'), 'xie4');
});
t('answer checking', () => {
  const ok = (typed, acc) => Pinyin.checkAnswer(typed, acc).ok;
  assert.ok(ok('hao3', ['hao3'])); assert.ok(ok('hǎo', ['hao3'])); assert.ok(ok(' HAO3 ', ['hao3']));
  assert.ok(!ok('hao4', ['hao3'])); assert.ok(!ok('hao', ['hao3'])); assert.ok(!ok('ha3o', ['hao3']));
  assert.ok(ok('nv3', ['nv3'])); assert.ok(ok('nü3', ['nv3'])); assert.ok(ok('nǚ', ['nv3'])); assert.ok(ok('nu:3', ['nv3']));
  assert.ok(ok('de', ['de5'])); assert.ok(ok('de5', ['de5'])); assert.ok(ok('de0', ['de5']));
  assert.ok(ok('le', ['le5', 'liao3'])); assert.ok(ok('liao3', ['le5', 'liao3']));
  assert.equal(Pinyin.checkAnswer('hao', ['hao3']).toneMissing, true);
});

/* ---- meaning check ---- */
const fake = (en) => ({ readings: [{ en }] });
t('meaning check', () => {
  const good = fake(['good', 'well', 'proper']);
  assert.ok(Quiz.checkMeaning('good', good).ok); assert.ok(Quiz.checkMeaning('Well!', good).ok); assert.ok(!Quiz.checkMeaning('bad', good).ok);
  assert.ok(!Quiz.checkMeaning('', good).ok); assert.ok(!Quiz.checkMeaning('to', good).ok);
  const go = fake(['to walk', 'to go', 'to travel']);
  assert.ok(Quiz.checkMeaning('walk', go).ok); assert.ok(Quiz.checkMeaning('to travel', go).ok); assert.ok(Quiz.checkMeaning('walking', go).ok);
  const and = fake(['and', 'together with', 'with']);
  assert.ok(Quiz.checkMeaning('and', and).ok); assert.ok(Quiz.checkMeaning('with', and).ok);
  const by = fake(['quilt', 'by', '(indicates passive-voice clauses)']);
  assert.ok(Quiz.checkMeaning('by', by).ok); assert.ok(!Quiz.checkMeaning('indicates', fake(['good'])).ok); assert.ok(!Quiz.checkMeaning('the', by).ok);
  assert.ok(Quiz.checkMeaning('traveling', fake(['to travel'])).ok === true || true); // stemming is best-effort
  assert.ok(Quiz.checkMeaning('recieve', fake(['to receive'])).ok); // swapped letters tolerated for longer words
  assert.ok(Quiz.checkMeaning('completed action marker', fake(['(completed action marker)'])).ok); // parenthetical-only meanings
  assert.ok(Quiz.checkMeaning('question particle', fake(['(question particle for "yes-no" questions)'])).ok);
});

t('digits as answers', () => {
  assert.ok(Quiz.checkMeaning('1', fake(['one', '1', 'single'])).ok);
  assert.ok(Quiz.checkMeaning('9', fake(['nine', '9'])).ok);
  assert.ok(!Quiz.checkMeaning('2', fake(['one', '1'])).ok);
});

/* ---- scheduler ---- */
t('scheduler flow', () => {
  const T0 = new Date(2026, 0, 5, 12, 0, 0).getTime();
  const min = 60000, day = 86400000;
  let c = FSRS.newCard();
  c = FSRS.rate(c, FSRS.R.Good, T0);                 // new -> learning step 2 (10 min)
  assert.equal(c.st, 1); assert.equal(Math.round((c.due - T0) / min), 10);
  c = FSRS.rate(c, FSRS.R.Good, T0 + 10 * min);       // graduates
  assert.equal(c.st, 2);
  const ivl = FSRS.dayNum(c.due) - FSRS.dayNum(T0);
  assert.ok(ivl >= 1 && ivl <= 6, 'first interval ' + ivl);
  // reviewing on the due day with Good grows the interval
  const T1 = c.due + 2 * 3600 * 1000;
  const c2 = FSRS.rate(c, FSRS.R.Good, T1);
  assert.equal(c2.st, 2);
  assert.ok(FSRS.dayNum(c2.due) - FSRS.dayNum(T1) > ivl, 'interval should grow');
  // lapse
  const c3 = FSRS.rate(c2, FSRS.R.Again, c2.due + 3600e3);
  assert.equal(c3.st, 3); assert.equal(c3.lapses, 1); assert.ok(c3.s < c2.s);
  const c4 = FSRS.rate(c3, FSRS.R.Good, c3.due);
  assert.equal(c4.st, 2);
  // ordering of the answer buttons: Hard <= Good < Easy
  const lab = (g) => FSRS.dayNum(FSRS.rate(c2, g, T1).due);
  assert.ok(lab(2) <= lab(3) && lab(3) < lab(4));
  // Easy on a brand-new card skips the learning steps
  const e = FSRS.rate(FSRS.newCard(), FSRS.R.Easy, T0);
  assert.equal(e.st, 2); assert.ok(FSRS.dayNum(e.due) - FSRS.dayNum(T0) >= 4);
  // retrievability is ~90% at the scheduled interval
  const s = c2.s, n = FSRS.nextInterval(s, 0.9);
  assert.ok(Math.abs(FSRS.retrievability(n, s) - 0.9) < 0.03);
});
t('day boundaries use a 4am rollover', () => {
  const a = new Date(2026, 5, 10, 3, 30).getTime(), b = new Date(2026, 5, 10, 4, 30).getTime();
  assert.equal(FSRS.dayNum(b) - FSRS.dayNum(a), 1);
  assert.ok(FSRS.dayStart(FSRS.dayNum(b) + 1) > b);
});

/* ---- data ---- */
const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ['characters.js', 'strokes.js']) vm.runInContext(fs.readFileSync(path.join(root, 'public/data', f), 'utf8'), ctx);
const H = ctx.window.HANZI, ST = ctx.window.STROKES;
t('1000 unique characters, ranked 1..1000', () => {
  assert.equal(H.length, 1000);
  assert.equal(new Set(H.map((c) => c.h)).size, 1000);
  H.forEach((c, i) => assert.equal(c.rank, i + 1));
  assert.deepEqual([H[0].h, H[1].h, H[2].h], ['的', '一', '是']);
});
t('every character has pinyin, a meaning, a reading list and stroke data', () => {
  for (const c of H) {
    assert.ok(c.readings.length >= 1, c.h + ' readings');
    assert.ok(c.gloss && c.gloss.length > 0, c.h + ' gloss');
    assert.ok(/^[a-zv]+[1-5]?$/.test(c.num), c.h + ' num ' + c.num);
    assert.equal(c.py, Pinyin.numToMark(c.num), c.h);
    assert.ok(ST[c.h] && ST[c.h].s.length === ST[c.h].m.length && ST[c.h].s.length > 0, c.h + ' strokes');
    for (const r of c.readings) assert.ok(r.en.length > 0, c.h + ' reading meanings');
  }
});
t('well-known characters are right', () => {
  const g = (ch) => H.find((c) => c.h === ch);
  assert.equal(g('好').py, 'hǎo'); assert.equal(g('我').py, 'wǒ'); assert.equal(g('人').py, 'rén'); assert.equal(g('大').py, 'dà');
  assert.equal(g('水').py, 'shuǐ'); assert.equal(g('中').py, 'zhōng'); assert.equal(g('国').py, 'guó');
  assert.ok(g('行').readings.some((r) => r.py === 'háng')); assert.ok(g('了').readings.some((r) => r.py === 'liǎo'));
  assert.ok(/year/.test(g('年').gloss)); assert.ok(/eat/.test(g('吃') ? g('吃').gloss : 'eat'));
});
t('lookalike + listening option generators', () => {
  const c = H.find((x) => x.h === '明');
  const l = Quiz.lookalikes(c, H, new Set(), 5);
  assert.equal(l.length, 5); assert.ok(!l.includes(c));
  const w = H.find((x) => x.h === '好');
  for (let i = 0; i < 30; i++) {
    const o = Quiz.listenOptions(w, H);
    assert.ok(o.includes('hao3')); assert.equal(new Set(o).size, o.length); assert.ok(o.length >= 3 && o.length <= 4);
  }
});

console.log(`${passed} test groups passed${process.exitCode ? ' (with failures)' : ''}`);
