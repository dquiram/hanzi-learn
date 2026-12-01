/*
 * Test fixture: the FSRS-6 memory model, copied from open-spaced-repetition/ts-fsrs
 * (packages/fsrs/src/models/fsrs-6/algorithm.ts, MIT licence) with its imports replaced
 * by tiny local stand-ins. It is used only to check that public/js/fsrs.js computes the
 * same numbers as the reference implementation.
 */
export enum Rating { Manual = 0, Again = 1, Hard = 2, Good = 3, Easy = 4 }
export type Grade = 1 | 2 | 3 | 4
export type FSRSState = { difficulty: number; stability: number }
type ModelBounds = { sMin: number; sMax: number; dMin: number; dMax: number }
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)
const roundTo = (n: number, d: number) => { const f = 10 ** d; return Math.round(n * f) / f }

export const computeDecayFactor = (decayOrParams: number | number[] | readonly number[]) => {
  const decay = typeof decayOrParams === 'number' ? -decayOrParams : -decayOrParams[20]
  const factor = Math.exp(Math.pow(decay, -1) * Math.log(0.9)) - 1.0
  return { decay, factor: roundTo(factor, 8) }
}

export class FSRS6Algorithm {
  private decayWeight = Number.NaN
  private decay = 0
  private factor = 0
  forgetting_curve: (elapsed_days: number, stability: number) => number

  constructor(private weights: number[], private enableShortTerm: boolean, private bounds: ModelBounds) {
    this.forgetting_curve = (elapsed_days, stability) => {
      const { decay, factor } = this.getDecayFactor()
      return roundTo(Math.pow(1 + (factor * elapsed_days) / stability, decay), 8)
    }
  }

  private getDecayFactor() {
    const decayWeight = this.weights[20]
    if (decayWeight !== this.decayWeight) {
      const { decay, factor } = computeDecayFactor(decayWeight)
      this.decayWeight = decayWeight
      this.decay = decay
      this.factor = factor
    }
    return { decay: this.decay, factor: this.factor }
  }

  init_stability(g: Grade): number { return clamp(this.weights[g - 1], this.bounds.sMin, this.bounds.sMax) }

  init_difficulty(g: Grade): number {
    const w = this.weights
    return roundTo(w[4] - Math.exp((g - 1) * w[5]) + 1, 8)
  }

  next_interval(s: number, desired_retention: number): number {
    const { decay, factor } = this.getDecayFactor()
    return Math.max(Math.round((s / factor) * (Math.pow(desired_retention, 1 / decay) - 1)), 1)
  }

  linear_damping(delta_d: number, old_d: number): number { return roundTo((delta_d * (10 - old_d)) / 9, 8) }

  next_difficulty(d: number, g: Grade): number {
    const delta_d = -this.weights[6] * (g - 3)
    const next_d = d + this.linear_damping(delta_d, d)
    return clamp(this.mean_reversion(this.init_difficulty(Rating.Easy), next_d), 1, 10)
  }

  mean_reversion(init: number, current: number): number {
    const w = this.weights
    return roundTo(w[7] * init + (1 - w[7]) * current, 8)
  }

  next_recall_stability(d: number, s: number, r: number, g: Grade): number {
    const w = this.weights
    const hard_penalty = Rating.Hard === g ? w[15] : 1
    const easy_bound = Rating.Easy === g ? w[16] : 1
    return roundTo(
      clamp(
        s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp((1 - r) * w[10]) - 1) * hard_penalty * easy_bound),
        this.bounds.sMin, this.bounds.sMax),
      8)
  }

  next_forget_stability(d: number, s: number, r: number): number {
    const w = this.weights
    return roundTo(
      clamp(w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - r) * w[14]), this.bounds.sMin, this.bounds.sMax),
      8)
  }

  next_short_term_stability(s: number, g: Grade): number {
    const w = this.weights
    const sinc = Math.pow(s, -w[19]) * Math.exp(w[17] * (g - 3 + w[18]))
    const maskedSinc = g >= Rating.Hard ? Math.max(sinc, 1.0) : sinc
    return roundTo(clamp(s * maskedSinc, this.bounds.sMin, this.bounds.sMax), 8)
  }

  next_state(memory_state: FSRSState | null, t: number, g: number, r?: number): FSRSState {
    const { difficulty: d, stability: s } = memory_state ?? { difficulty: 0, stability: 0 }
    const grade = g as Grade
    if (d === 0 && s === 0) {
      return { difficulty: clamp(this.init_difficulty(grade), 1, 10), stability: this.init_stability(grade) }
    }
    const w = this.weights
    r = typeof r === 'number' ? r : this.forgetting_curve(t, s)
    let new_s: number
    if (t === 0 && this.enableShortTerm) {
      new_s = this.next_short_term_stability(s, grade)
    } else if (g === 1) {
      const s_after_fail = this.next_forget_stability(d, s, r)
      let [w_17, w_18] = [0, 0]
      if (this.enableShortTerm) { w_17 = w[17]; w_18 = w[18] }
      const next_s_min = s / Math.exp(w_17 * w_18)
      new_s = clamp(roundTo(next_s_min, 8), this.bounds.sMin, s_after_fail)
    } else {
      new_s = this.next_recall_stability(d, s, r, grade)
    }
    const new_d = this.next_difficulty(d, grade)
    return { difficulty: new_d, stability: new_s }
  }
}
