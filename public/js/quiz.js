/* Question generation + answer checking (pure logic, no DOM). */
(function (root) {
  'use strict';

  const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'be', 'is', 'are', 'or', 'sb', 'sth', 'etc', 'one', "one's", 'used', 'use', 'usually', 'for']);
  // short function words that are legitimate one-word answers (e.g. 和 = "and", 被 = "by")
  const FUNC_OK = new Set(['and', 'with', 'by', 'of', 'in', 'on', 'at', 'from', 'i', 'me', 'my', 'we', 'you', 'he', 'she', 'it', 'they',
    'not', 'no', 'if', 'or', 'but', 'this', 'that', 'here', 'there', 'what', 'who', 'how', 'why', 'when', 'where', 'which', 'so', 'as',
    'also', 'again', 'very', 'all', 'up', 'down', 'out', 'can', 'will', 'have', 'do', 'go', 'come', 'to', 'for', 'be', 'than', 'then', 'only', 'just']);

  const norm = (s) => s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
  const stem = (w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w.replace(/s$/, ''));
  // like norm() but keeps what is inside parentheses (grammar words are often only described that way)
  const normKeep = (s) => s.toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = (s) => normKeep(s).split(' ').filter(Boolean);
  function lev1(a, b) { // true if one insertion, deletion, substitution or adjacent swap turns a into b
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    if (a.length === b.length) {
      let i = 0;
      while (i < a.length && a[i] === b[i]) i++;
      if (i < a.length - 1 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) return true;
    }
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  }

  /** All meaning strings of a character (every reading). */
  function allMeanings(c) { return c.readings.flatMap((r) => r.en); }

  function checkMeaning(typed, c) {
    const t = norm(typed).replace(/^to /, '');
    if (!t) return { ok: false };
    const meanings = allMeanings(c);
    const phrases = meanings.flatMap((m) => [norm(m), normKeep(m)]).map((m) => m.replace(/^to /, '')).filter(Boolean);
    if (phrases.includes(t)) return { ok: true };
    const typedToks = t.split(' ').filter(Boolean);
    const vocab = new Set(), vocabStem = new Set();
    for (const m of meanings) for (const w of tokens(m)) { vocab.add(w); if (!STOP.has(w)) vocabStem.add(stem(w)); }
    if (typedToks.length === 1 && FUNC_OK.has(typedToks[0]) && vocab.has(typedToks[0])) return { ok: true };
    for (const w of typedToks) {
      if (STOP.has(w) || w.length < 3) continue;
      const s = stem(w);
      if (vocabStem.has(s)) return { ok: true };
      if (s.length >= 5) for (const v of vocabStem) if (v.length >= 5 && lev1(s, v)) return { ok: true, typo: true };
    }
    return { ok: false };
  }

  const INITIALS = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'];
  function splitSyllable(num) {
    const base = num.replace(/[0-5]$/, '');
    const ini = INITIALS.find((i) => base.startsWith(i)) || '';
    return { base, ini, fin: base.slice(ini.length), tone: (num.match(/([0-5])$/) || [0, '5'])[1] };
  }

  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  /** Characters that look alike (shared radical / components / similar stroke count) -> distractors for meaning->character. */
  function lookalikes(c, all, known, n) {
    const mine = new Set(c.parts.map((p) => p.c));
    const scored = [];
    for (const o of all) {
      if (o.id === c.id) continue;
      let s = 0;
      if (o.rad === c.rad) s += 3;
      for (const p of o.parts) if (mine.has(p.c)) s += 2.5;
      if (mine.has(o.h) || o.parts.some((p) => p.c === c.h)) s += 3;
      if (Math.abs(o.sc - c.sc) <= 1) s += 1;
      if (known && known.has(o.id)) s += 1.5;
      s += Math.random() * 2.2;
      scored.push([s, o]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, n).map((x) => x[1]);
  }

  /** 4 pinyin options for the listening card: same syllable in other tones + a similar-sounding syllable. */
  function listenOptions(c, all) {
    const right = c.readings[0].num;
    const { base, ini, fin, tone } = splitSyllable(right);
    const tones = ['1', '2', '3', '4'].filter((t) => t !== tone);
    const opts = [right];
    shuffle(tones).slice(0, 2).forEach((t) => opts.push(base + t));
    const sim = shuffle(all.slice()).find((o) => {
      const s = splitSyllable(o.readings[0].num);
      return s.base !== base && (s.fin === fin || (ini && s.ini === ini));
    });
    if (sim) { const s = splitSyllable(sim.readings[0].num); opts.push(s.base + (s.tone === '5' ? '1' : s.tone)); }
    while (opts.length < 4) { const t = shuffle(tones.slice())[0]; const cand = base + t; if (!opts.includes(cand)) opts.push(cand); else break; }
    return shuffle([...new Set(opts)]);
  }

  root.Quiz = { checkMeaning, lookalikes, listenOptions, splitSyllable, shuffle, allMeanings };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Quiz;
})(typeof window !== 'undefined' ? window : globalThis);
