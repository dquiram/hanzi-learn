#!/usr/bin/env node
/**
 * Rough workload forecast: how many reviews per day will the schedule ask for?
 *   node scripts/simulate-workload.mjs [newPerDay=10] [cardsPerChar=4] [retention=0.9] [days=240]
 * Simulated learner recalls each card with the probability FSRS predicts (so ~retention on average).
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const F = require('../public/js/fsrs.js');

const newPerDay = Number(process.argv[2] || 10);
const perChar = Number(process.argv[3] || 4);
const retention = Number(process.argv[4] || 0.9);
const days = Number(process.argv[5] || 240);
const DAY = 86400000;
const start = new Date(2026, 0, 5, 9, 0, 0).getTime();
let seed = 7;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

const cards = [];
let introduced = 0;
const perDay = [];
for (let d = 0; d < days; d++) {
  const now = start + d * DAY;
  let n = 0;
  // new characters
  for (let i = 0; i < newPerDay && introduced < 1000; i++, introduced++)
    for (let f = 0; f < perChar; f++) cards.push(F.rate(F.newCard(), F.R.Good, now, { retention })); // lesson quiz = first retrieval
  // reviews (the 10-minute re-test of today's new cards counts too)
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const due = c.st === 1 ? c.due <= now + 11 * 60000 : c.due <= now + 6 * 3600000;
    if (!due) continue;
    const t = Math.max(0, (now - c.last) / DAY);
    const p = c.st === 1 ? 0.97 : F.retrievability(t, c.s);
    const g = rnd() < p ? F.R.Good : F.R.Again;
    let nc = F.rate(c, g, now, { retention }); n++;
    let guard = 0;
    while (nc.st !== 2 && guard++ < 6) { // learning / relearning steps finished within the day
      const ok = rnd() < 0.95;
      nc = F.rate(nc, ok ? F.R.Good : F.R.Again, Math.max(now, nc.due), { retention }); n++;
    }
    cards[i] = nc;
  }
  perDay.push(n);
}
const avg = (a) => (a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(0);
const lastNewDay = Math.ceil(1000 / newPerDay);
console.log(`new/day=${newPerDay} cards/char=${perChar} retention=${retention}`);
console.log(`all 1000 characters introduced by day ${lastNewDay}`);
for (const d of [14, 30, 60, lastNewDay, lastNewDay + 30, lastNewDay + 90, days]) {
  if (d <= days) console.log(`day ${String(d).padStart(3)}: ${perDay[d - 1]} reviews`);
}
console.log(`peak: ${Math.max(...perDay)} reviews/day; average over days 30-${lastNewDay}: ${avg(perDay.slice(29, lastNewDay))}; average in the last 60 days: ${avg(perDay.slice(-60))}`);
