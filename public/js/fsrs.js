/* FSRS-6 memory model + a small Anki-style scheduler (learning steps) on top.
 *
 * The memory-model maths is a plain-JS port of the FSRS-6 reference implementation
 * (open-spaced-repetition/ts-fsrs, default parameters). FSRS predicts, for every card,
 * the probability that you can still recall it, and schedules the next review for the
 * moment that probability drops to your target retention (default 90%).
 *
 * Card fields:  st 0=new 1=learning 2=review 3=relearning
 *               s stability (days), d difficulty (1-10), due (ms), last (ms),
 *               step (learning step index), reps, lapses
 */
(function (root) {
  'use strict';

  const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666,
    0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
  const S_MIN = 0.001, S_MAX = 36500, D_MIN = 1, D_MAX = 10, INIT_S_MAX = 100;
  const DECAY = -W[20];
  const FACTOR = Math.round((Math.exp(Math.log(0.9) / DECAY) - 1) * 1e8) / 1e8; // rounded like the reference

  const LEARN_STEPS = [1, 10];   // minutes (new cards)
  const RELEARN_STEPS = [10];    // minutes (after a lapse)
  const MIN = 60 * 1000, DAY = 24 * 60 * MIN;
  const DAY_ROLLOVER_H = 4;      // "today" ends at 04:00 local time

  const R = { Again: 1, Hard: 2, Good: 3, Easy: 4 };

  const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
  const round8 = (x) => Math.round(x * 1e8) / 1e8;

  /* ---------- day arithmetic (local time, 4am rollover) ---------- */
  function dayNum(ts) {
    const off = new Date(ts).getTimezoneOffset() * MIN;
    return Math.floor((ts - off - DAY_ROLLOVER_H * 60 * MIN) / DAY);
  }
  function dayStart(n) { // ms timestamp where day number n begins
    const guess = n * DAY + DAY_ROLLOVER_H * 60 * MIN;
    const off = new Date(guess).getTimezoneOffset() * MIN;
    return guess + off;
  }

  /* ---------- FSRS-6 formulas ---------- */
  const retrievability = (t, s) => round8(Math.pow(1 + (FACTOR * t) / s, DECAY));
  const initS = (g) => clamp(W[g - 1], S_MIN, INIT_S_MAX);
  const initD = (g) => round8(W[4] - Math.exp((g - 1) * W[5]) + 1);
  function nextInterval(s, retention, maxIvl) {
    const ivl = Math.round((s / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1));
    return clamp(ivl, 1, maxIvl || 36500);
  }
  function nextD(d, g) {
    const delta = -W[6] * (g - 3);
    const nd = d + round8((delta * (10 - d)) / 9);
    return clamp(round8(W[7] * initD(4) + (1 - W[7]) * nd), 1, 10);
  }
  function recallS(d, s, r, g) {
    const hard = g === R.Hard ? W[15] : 1;
    const easy = g === R.Easy ? W[16] : 1;
    return round8(clamp(
      s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * hard * easy),
      S_MIN, S_MAX));
  }
  function forgetS(d, s, r) {
    return round8(clamp(
      W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]),
      S_MIN, S_MAX));
  }
  function shortS(s, g) {
    const sinc = Math.pow(s, -W[19]) * Math.exp(W[17] * (g - 3 + W[18]));
    const masked = g >= R.Hard ? Math.max(sinc, 1.0) : sinc;
    return round8(clamp(s * masked, S_MIN, S_MAX));
  }

  /** New memory state {d, s} after a review. mem=null for a never-reviewed card. t = elapsed whole days. */
  function nextState(mem, t, g) {
    if (!mem || (mem.d === 0 && mem.s === 0)) return { d: clamp(initD(g), 1, 10), s: initS(g) };
    const { d, s } = mem;
    const r = retrievability(t, s);
    let ns;
    if (t === 0) ns = shortS(s, g);
    else if (g === R.Again) {
      const afterFail = forgetS(d, s, r);
      const minS = s / Math.exp(W[17] * W[18]);
      ns = clamp(round8(minS), S_MIN, afterFail);
    } else ns = recallS(d, s, r, g);
    return { d: nextD(d, g), s: ns };
  }

  /* ---------- scheduler ---------- */
  function newCard() { return { st: 0, s: 0, d: 0, due: 0, last: 0, step: 0, reps: 0, lapses: 0 }; }

  /** Pure function: returns the card after rating it. opts: {retention, maxIvl}. */
  function rate(card, g, now, opts) {
    opts = opts || {};
    const retention = opts.retention || 0.9;
    const maxIvl = opts.maxIvl || 36500;
    const c = Object.assign({}, card);
    const t = c.last ? Math.max(0, dayNum(now) - dayNum(c.last)) : 0;
    const mem = c.st === 0 ? null : { d: c.d, s: c.s };
    const m = nextState(mem, t, g);
    c.d = m.d; c.s = m.s; c.last = now; c.reps++;

    const graduate = () => {
      c.st = 2; c.step = 0;
      let ivl = nextInterval(c.s, retention, maxIvl);
      if (g === R.Easy) ivl = Math.max(ivl, 2);
      c.due = dayStart(dayNum(now) + ivl);
    };

    if (c.st === 0 || c.st === 1 || c.st === 3) {
      const steps = c.st === 3 ? RELEARN_STEPS : LEARN_STEPS;
      if (c.st === 0) { c.st = 1; c.step = 0; }
      if (g === R.Again) { c.step = 0; c.due = now + steps[0] * MIN; }
      else if (g === R.Hard) {
        const a = steps[c.step];
        const delay = c.step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2 : a;
        c.due = now + delay * MIN;
      } else if (g === R.Good) {
        if (c.step + 1 < steps.length) { c.step++; c.due = now + steps[c.step] * MIN; }
        else graduate();
      } else graduate();
    } else { // review
      if (g === R.Again) {
        c.lapses++; c.st = 3; c.step = 0; c.due = now + RELEARN_STEPS[0] * MIN;
      } else {
        // keep Hard < Good < Easy intervals strictly increasing, as the reference scheduler does
        const sH = nextState(mem, t, R.Hard).s, sG = nextState(mem, t, R.Good).s, sE = nextState(mem, t, R.Easy).s;
        let iH = nextInterval(sH, retention, maxIvl), iG = nextInterval(sG, retention, maxIvl), iE = nextInterval(sE, retention, maxIvl);
        iH = Math.min(iH, iG); iG = Math.max(iG, iH + 1); iE = Math.max(iE, iG + 1);
        const ivl = g === R.Hard ? iH : g === R.Good ? iG : iE;
        c.st = 2; c.step = 0; c.due = dayStart(dayNum(now) + ivl);
      }
    }
    return c;
  }

  /** Human text for the time until a card's next review after a given rating (button labels). */
  function previewLabel(card, g, now, opts) {
    const n = rate(card, g, now, opts);
    const ms = n.due - now;
    if (ms < 60 * MIN) return Math.max(1, Math.round(ms / MIN)) + 'm';
    if (n.st === 1 || n.st === 3) return Math.round(ms / MIN) + 'm';
    const days = Math.max(1, Math.round((dayNum(n.due) - dayNum(now))));
    if (days < 30) return days + 'd';
    if (days < 365) return (days / 30).toFixed(days < 90 ? 1 : 0).replace(/\.0$/, '') + 'mo';
    return (days / 365).toFixed(1).replace(/\.0$/, '') + 'y';
  }

  /** Current recall probability of a review/relearning card (null for new). */
  function currentR(card, now) {
    if (!card || card.st === 0 || !card.s) return null;
    const t = Math.max(0, (now - card.last) / DAY);
    return retrievability(t, card.s);
  }

  const api = { R, W, LEARN_STEPS, RELEARN_STEPS, MIN, DAY, dayNum, dayStart, retrievability, nextInterval,
    nextState, newCard, rate, previewLabel, currentR, initS, initD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FSRS = api;
})(typeof window !== 'undefined' ? window : globalThis);
