/* Pinyin helpers: numeric <-> tone marks, tolerant answer checking.
   Works in the browser (window.Pinyin) and in Node (module.exports). */
(function (root) {
  'use strict';

  const MARKS = {
    a: ['ā', 'á', 'ǎ', 'à'],
    e: ['ē', 'é', 'ě', 'è'],
    i: ['ī', 'í', 'ǐ', 'ì'],
    o: ['ō', 'ó', 'ǒ', 'ò'],
    u: ['ū', 'ú', 'ǔ', 'ù'],
    ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
  };

  // reverse lookup: marked vowel -> [plain vowel, tone]
  const UNMARK = {};
  for (const [plain, arr] of Object.entries(MARKS)) {
    arr.forEach((m, i) => { UNMARK[m] = [plain, i + 1]; });
  }

  /** Normalise a numeric syllable to canonical form: lowercase, ü/u: -> v, tone 0 -> 5. */
  function canonNumeric(s) {
    s = String(s).trim().toLowerCase().replace(/u:/g, 'v').replace(/ü/g, 'v');
    const m = s.match(/^([a-z]+?)([0-5])?$/);
    if (!m) return s;
    let tone = m[2];
    if (tone === '0') tone = '5';
    return m[1] + (tone || '');
  }

  /** "hao3" -> "hǎo", "lv4" -> "lǜ", "de5" -> "de", "r5" -> "r". */
  function numToMark(numeric) {
    const c = canonNumeric(numeric);
    const m = c.match(/^([a-z]+?)([1-5])?$/);
    if (!m) return numeric;
    let base = m[1].replace(/v/g, 'ü');
    const tone = m[2] ? parseInt(m[2], 10) : 5;
    if (tone === 5) return base;
    const idx = pickVowelIndex(base);
    if (idx < 0) return base;
    const v = base[idx];
    return base.slice(0, idx) + MARKS[v][tone - 1] + base.slice(idx + 1);
  }

  function pickVowelIndex(s) {
    let i = s.indexOf('a');
    if (i >= 0) return i;
    i = s.indexOf('e');
    if (i >= 0) return i;
    i = s.indexOf('ou');
    if (i >= 0) return i; // the "o" of "ou"
    for (let k = s.length - 1; k >= 0; k--) if ('iouü'.includes(s[k])) return k;
    return -1;
  }

  /** "hǎo" -> "hao3"; "hao3" -> "hao3"; "hao" -> "hao" (tone unknown). */
  function markToNum(s) {
    s = String(s).trim().toLowerCase().replace(/u:/g, 'v').replace(/ü/g, 'v');
    let tone = '';
    let out = '';
    for (const ch of s) {
      if (UNMARK[ch]) {
        out += UNMARK[ch][0] === 'ü' ? 'v' : UNMARK[ch][0];
        tone = String(UNMARK[ch][1]);
      } else {
        out += ch;
      }
    }
    // ǖ etc. map to plain ü which we already turned into v above via UNMARK
    const m = out.match(/^([a-zv]+)([0-5])?$/);
    if (!m) return out;
    let t = m[2] || tone;
    if (t === '0') t = '5';
    return m[1] + t;
  }

  /** Tone number (1-5) of a marked or numeric syllable. */
  function toneOf(s) {
    const n = markToNum(s);
    const m = n.match(/([1-5])$/);
    if (m) return parseInt(m[1], 10);
    return 5; // no tone info == neutral/unknown
  }

  /**
   * Check a typed answer against a list of acceptable numeric syllables.
   * Returns { ok, toneMissing, normalized }.
   *  - tone numbers, tone marks, ü / v / u: all accepted
   *  - missing tone is accepted ONLY for neutral-tone answers
   */
  function checkAnswer(typed, acceptedNumeric) {
    const t = markToNum(typed.replace(/\s+/g, ''));
    const m = t.match(/^([a-zv]+)([1-5])?$/);
    if (!m) return { ok: false, toneMissing: false, normalized: t };
    const base = m[1];
    const tone = m[2] || '';
    let toneMissing = false;
    for (const acc of acceptedNumeric) {
      const a = canonNumeric(acc);
      const am = a.match(/^([a-zv]+)([1-5])?$/);
      if (!am) continue;
      const aBase = am[1];
      const aTone = am[2] || '5';
      if (aBase !== base) continue;
      if (tone === aTone) return { ok: true, toneMissing: false, normalized: t };
      if (tone === '' && aTone === '5') return { ok: true, toneMissing: false, normalized: t };
      if (tone === '') toneMissing = true;
    }
    return { ok: false, toneMissing, normalized: t };
  }

  /** Live preview for the input box: converts "hao3" -> "hǎo" as you type. */
  function previewTyped(s) {
    const t = s.trim();
    if (!t) return '';
    if (/[1-5]$/.test(t) || /[ā-ǜ]/.test(t)) return numToMark(markToNum(t));
    return t;
  }

  const api = { numToMark, markToNum, canonNumeric, toneOf, checkAnswer, previewTyped };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Pinyin = api;
})(typeof window !== 'undefined' ? window : globalThis);
