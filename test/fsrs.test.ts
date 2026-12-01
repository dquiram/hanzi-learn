// Compares public/js/fsrs.js with the reference FSRS-6 implementation on random review histories.
// Run:  npx tsx test/fsrs.test.ts
import { createRequire } from 'node:module'
import { FSRS6Algorithm } from './fsrs-reference.ts'

const require = createRequire(import.meta.url)
const F = require('../public/js/fsrs.js')

const alg = new FSRS6Algorithm(F.W, true, { sMin: 0.001, sMax: 36500, dMin: 1, dMax: 10 })
let seed = 12345
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296

let n = 0
let maxDiff = 0
for (let trial = 0; trial < 2000; trial++) {
  let mine: any = null
  let ref: any = null
  for (let step = 0; step < 25; step++) {
    const g = 1 + Math.floor(rnd() * 4)
    const t = step === 0 ? 0 : rnd() < 0.3 ? 0 : Math.floor(rnd() * 120)
    ref = alg.next_state(ref, t, g)
    mine = F.nextState(mine, t, g)
    const diff = Math.max(Math.abs(ref.stability - mine.s) / ref.stability, Math.abs(ref.difficulty - mine.d))
    maxDiff = Math.max(maxDiff, diff)
    n++
    if (diff > 1e-9) {
      console.log('MISMATCH', { trial, step, g, t, ref, mine })
      process.exit(1)
    }
  }
}
for (const s of [0.5, 3, 10, 80, 900]) {
  for (const r of [0.8, 0.9, 0.95]) {
    if (alg.next_interval(s, r) !== F.nextInterval(s, r)) {
      console.log('INTERVAL MISMATCH', s, r, alg.next_interval(s, r), F.nextInterval(s, r))
      process.exit(1)
    }
  }
}
console.log(`OK: ${n} random transitions match the reference (max relative diff ${maxDiff}); intervals match.`)
