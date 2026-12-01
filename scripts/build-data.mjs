#!/usr/bin/env node
/**
 * Builds public/data/characters.js and public/data/strokes.js from open datasets.
 *
 *   SOURCES=/path/to/sources node scripts/build-data.mjs
 *
 * Expected files in $SOURCES (see scripts/fetch-sources.sh):
 *   hanzi_db.csv                         hanziDB.csv  (Jun Da frequency rank, radical, strokes, HSK)
 *   cedict_1_0_ts_utf-8_mdbg.txt         CC-CEDICT    (readings + English meanings)
 *   hsk-complete.json                    complete-hsk-vocabulary (example words, word frequency)
 *   mmh-dictionary.txt, mmh-graphics.txt Make Me a Hanzi (components, etymology, stroke order)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pinyin = require('../public/js/pinyin.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = process.env.SOURCES || path.join(__dirname, '..', 'sources');
const OUT = path.join(__dirname, '..', 'public', 'data');
const N = Number(process.env.COUNT || 1000);

const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

/* ---------- 1. frequency list (Jun Da via hanziDB) ---------- */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const freq = parseCsv(read('hanzi_db.csv'))
  .map((r) => ({ ...r, rank: Number(r.frequency_rank) }))
  .sort((a, b) => a.rank - b.rank)
  .slice(0, N);
const topSet = new Set(freq.map((r) => r.character));
const freqRank = new Map(freq.map((r) => [r.character, r.rank]));
if (freq.length !== N) throw new Error(`expected ${N} rows, got ${freq.length}`);

/* ---------- 2. CC-CEDICT single-character entries ---------- */
const cedict = new Map(); // simplified char -> [{trad, num, defs}]
const cedictWords = []; // 2-3 char words made only of top-N characters (fallback example words)
for (const line of read('cedict_1_0_ts_utf-8_mdbg.txt').split('\n')) {
  if (!line || line[0] === '#') continue;
  const m = line.match(/^(\S+) (\S+) \[([^\]]+)\] \/(.*)\/\s*$/);
  if (!m) continue;
  const [, trad, simp, py, defs] = m;
  const cs = [...simp];
  if (cs.length === 1 && topSet.has(simp)) {
    if (!cedict.has(simp)) cedict.set(simp, []);
    cedict.get(simp).push({ trad, py, defs: defs.split('/') });
  } else if (cs.length >= 2 && cs.length <= 3 && cs.every((c) => topSet.has(c)) && !/[A-Z]/.test(py)) {
    cedictWords.push({ simp, py, defs: defs.split('/') });
  }
}

const BAD_DEF = [
  /^surname\b/i, /^(old |archaic |unofficial |also written |also pr\.)?variant of\b/i, /^erhua variant/i,
  /^old variant/i, /^see /i, /^Taiwan pr\./i, /^also pr\./i, /^abbr\. for [^;]*\[/i, /^CL:/, /^japanese variant/i,
  /^(Cantonese|Hong Kong) pr/i, /^radical in Chinese characters/i, /^\(Tw\)$/,
  /variant of/i, /erroneous/i, /commonly pr\./i, /colloquial pr\./i, /\bpr\. \[/i,
];
const pickWordMeaning = (defs) => {
  for (const d of defs) {
    if (BAD_DEF.some((re) => re.test(d)) || /^[A-Z]/.test(d) || /^\(.*(dialect|slang|literary|archaic|Tw)/i.test(d)) continue;
    const c = cleanDef(d.split(';')[0]);
    if (c) return c.length > 48 ? c.slice(0, 46).trim() + '…' : c;
  }
  return '';
};
const cleanDef = (d) =>
  d
    .replace(/\s*CL:[^/;]*/g, '')
    .replace(/\s*\(Tw\)/g, '')
    .replace(/\s*Taiwan pr\. \[[^\]]*\]( when [^/;]*)?/g, '')
    .replace(/\|?[一-鿿]+\[[a-z:A-Z0-9 ]+\]/g, '') // cross refs like 趕[gan3]
    .replace(/\s{2,}/g, ' ')
    .trim();

/* ---------- 3. HSK words: reading frequency + example words ---------- */
const hsk = JSON.parse(read('hsk-complete.json'));
const readingWeight = new Map(); // char -> Map(numeric -> weight)
const wordsFor = new Map(); // char -> [{w, f, py, en}]
const addW = (c, num, w) => {
  if (!readingWeight.has(c)) readingWeight.set(c, new Map());
  const m = readingWeight.get(c);
  m.set(num, (m.get(num) || 0) + w);
};
for (const w of hsk) {
  const chars = [...w.simplified];
  const form = w.forms && w.forms[0];
  if (!form) continue;
  const nums = (form.transcriptions.numeric || '').trim().split(/\s+/).map(Pinyin.canonNumeric);
  const f = w.frequency || 99999;
  const aligned = chars.length === nums.length && chars.length >= 1;
  chars.forEach((c, i) => {
    if (!topSet.has(c)) return;
    if (aligned) addW(c, nums[i], 1 / Math.sqrt(f + 50));
    if (chars.length >= 2 && chars.length <= 3 && aligned) {
      if (!wordsFor.has(c)) wordsFor.set(c, []);
      wordsFor.get(c).push({
        w: w.simplified, f, num: nums.join(' '),
        py: nums.map(Pinyin.numToMark).join(' '),
        en: pickWordMeaning(form.meanings || []),
        i, // position of the char in the word
      });
    }
  });
}

/* ---------- 4. Make Me a Hanzi: components, etymology, strokes ---------- */
const mmh = new Map();
for (const line of read('mmh-dictionary.txt').split('\n')) {
  if (!line.trim()) continue;
  const o = JSON.parse(line);
  mmh.set(o.character, o);
}
const strokeData = {};
const wantStrokes = new Set(topSet);
// also fetch stroke data for components so the app can show them if desired (not needed -> skip)
for (const line of read('mmh-graphics.txt').split('\n')) {
  if (!line.trim()) continue;
  const o = JSON.parse(line);
  if (wantStrokes.has(o.character)) strokeData[o.character] = { s: o.strokes, m: o.medians };
}

const IDS = /[⿰-⿿㇯？?]/g; // ideographic description characters + unknown marker
function componentsOf(ch) {
  const e = mmh.get(ch);
  if (!e || !e.decomposition) return [];
  const comps = [...e.decomposition.replace(IDS, '')].filter((c) => c !== ch);
  const seen = new Set();
  const out = [];
  for (const c of comps) {
    if (seen.has(c)) continue;
    seen.add(c);
    const ce = mmh.get(c);
    let meaning = ce && ce.definition ? ce.definition.split(/[;,]/)[0].trim() : '';
    if (/kwukyel|^\s*$|^radical/i.test(meaning)) meaning = '';
    out.push({ c, m: meaning });
  }
  return out;
}

/* ---------- 5. assemble ---------- */
const report = { noCedict: [], noWords: [], fallbackGloss: [], strokesMissing: [] };
const chars = freq.map((r) => {
  const ch = r.character;
  const all = cedict.get(ch) || [];
  let entries = all.filter((e) => !/^[A-Z]/.test(e.py)); // skip proper-noun/surname-only readings...
  let surnameOnly = false;
  if (!entries.length && all.length) { entries = all; surnameOnly = true; } // ...unless that is all there is
  // group by reading
  const byReading = new Map();
  for (const e of entries) {
    const num = Pinyin.canonNumeric(e.py.replace(/\s+/g, ''));
    const defs = e.defs.filter((d) => surnameOnly || !BAD_DEF.some((re) => re.test(d))).map(cleanDef).filter((d) => d.length > 0 && d.length <= 90);
    if (!defs.length) continue;
    if (!byReading.has(num)) byReading.set(num, []);
    for (const d of defs) if (!byReading.get(num).includes(d)) byReading.get(num).push(d);
  }
  const weights = readingWeight.get(ch) || new Map();
  let readings = [...byReading.entries()].map(([num, defs], idx) => ({
    num, py: Pinyin.numToMark(num), en: defs.slice(0, 5), w: weights.get(num) || 0, idx,
  }));
  // order: words-based weight desc (what you will meet in real vocabulary), then CC-CEDICT order
  readings.sort((a, b) => b.w - a.w || a.idx - b.idx);
  // keep readings that occur in vocabulary, plus the first one; cap at 5
  readings = readings.filter((x, i) => i === 0 || x.w > 0).slice(0, 5);

  let fallback = false;
  if (!readings.length) {
    // fall back to hanziDB / Make Me a Hanzi data (flagged in the report)
    const e = mmh.get(ch);
    const defn = (r.definition || (e && e.definition) || '').split(/;\s*/).filter(Boolean);
    const pyMarked = r.pinyin || (e && e.pinyin && e.pinyin[0]) || '';
    readings = [{ num: Pinyin.markToNum(pyMarked), py: pyMarked, en: defn.slice(0, 4), w: 0, idx: 0 }];
    fallback = true;
    report.noCedict.push(ch);
  }

  const primary = readings[0];
  let gloss = '';
  for (const d of primary.en) {
    const next = gloss ? gloss + '; ' + d : d;
    if (gloss && next.length > 70) break;
    gloss = next;
    if (gloss.split('; ').length >= 3) break;
  }
  if (!gloss) report.fallbackGloss.push(ch);

  // example words: prefer frequent words; at most one per distinct word; prefer where the char uses a listed reading
  const nums = new Set(readings.map((x) => x.num));
  let words = (wordsFor.get(ch) || [])
    .filter((x) => nums.has(x.num.split(' ')[x.i]) && x.en)
    .sort((a, b) => a.f - b.f);
  const seenW = new Set();
  words = words.filter((x) => (seenW.has(x.w) ? false : (seenW.add(x.w), true)));
  // diversify: prefer words with different reading of the char first, then fill by frequency
  const chosen = [];
  const usedReading = new Set();
  for (const x of words) {
    const rd = x.num.split(' ')[x.i];
    if (!usedReading.has(rd)) { chosen.push(x); usedReading.add(rd); }
    if (chosen.length >= 3) break;
  }
  for (const x of words) {
    if (chosen.length >= 3) break;
    if (!chosen.includes(x)) chosen.push(x);
  }
  if (chosen.length < 3) {
    const have = new Set(chosen.map((x) => x.w));
    const cands = cedictWords
      .filter((x) => x.simp.includes(ch) && !have.has(x.simp))
      .map((x) => {
        const syl = x.py.trim().split(/\s+/).map(Pinyin.canonNumeric);
        const pos = [...x.simp].indexOf(ch);
        return { ...x, syl, pos, en: pickWordMeaning(x.defs) };
      })
      .filter((x) => x.en && x.en.length <= 34 && !/…|Buddhis|Tao|archaic|old |dialect|variant|abbr|medicine|dynasty|loanword|literary|ancient|classical|Duties|sovereign|\bsb\b/i.test(x.en))
      .filter((x) => x.syl.length === [...x.simp].length && nums.has(x.syl[x.pos]))
      .map((x) => ({ ...x, score: [...x.simp].reduce((a, c) => a + (freqRank.get(c) || 1000), 0) / x.simp.length + ([...x.simp].length === 2 ? 0 : 150) + x.en.length * 4 }))
      .sort((a, b) => a.score - b.score);
    for (const x of cands) {
      if (chosen.length >= 3) break;
      if (have.has(x.simp)) continue;
      have.add(x.simp);
      chosen.push({ w: x.simp, py: x.syl.map(Pinyin.numToMark).join(' '), en: x.en });
    }
  }
  if (!chosen.length) report.noWords.push(ch);

  const e = mmh.get(ch) || {};
  const ety = e.etymology
    ? { t: e.etymology.type, hint: e.etymology.hint || '', ph: e.etymology.phonetic || '', se: e.etymology.semantic || '' }
    : null;
  if (!strokeData[ch]) report.strokesMissing.push(ch);

  return {
    id: r.rank,
    h: ch,
    rank: r.rank,
    py: primary.py,
    num: primary.num,
    gloss,
    readings: readings.map((x) => ({ py: x.py, num: x.num, en: x.en })),
    rad: r.radical,
    sc: Number(r.stroke_count),
    hsk: r.hsk_level ? Number(r.hsk_level) : 0,
    parts: componentsOf(ch),
    ety,
    words: chosen.map((x) => ({ w: x.w, py: x.py, en: x.en })),
    fb: fallback ? 1 : 0,
  };
});

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(
  path.join(OUT, 'characters.js'),
  '/* Generated by scripts/build-data.mjs from open datasets (see README). */\nwindow.HANZI = ' + JSON.stringify(chars) + ';\n',
);
fs.writeFileSync(
  path.join(OUT, 'strokes.js'),
  '/* Stroke outlines + medians from Make Me a Hanzi (Arphic Public License). */\nwindow.STROKES = ' + JSON.stringify(strokeData) + ';\n',
);
fs.writeFileSync(path.join(OUT, 'build-report.json'), JSON.stringify(report, null, 1));

console.log('characters:', chars.length);
console.log('fallback (no CC-CEDICT entry):', report.noCedict.length, report.noCedict.join(''));
console.log('empty gloss:', report.fallbackGloss.join(''));
console.log('no example words:', report.noWords.length, report.noWords.join(''));
console.log('no stroke data:', report.strokesMissing.join(''));
