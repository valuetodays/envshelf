import { setTimeout as delay } from 'node:timers/promises'
import { ProbeError } from './config.mjs'

export const STAGES = Object.freeze(['variables', 'transfer', 'comparison', 'token_activity'])
const MAX_PER_STAGE = 2
const MAX_STAGES = 6
const MAX_PACE_MS = 1000

function exactKeys(object, keys) {
  return object !== null && typeof object === 'object' && Object.getPrototypeOf(object) === Object.prototype &&
    Object.keys(object).length === keys.length && keys.every(key => Object.hasOwn(object, key))
}

// A plan is finite, immutable and independent of browser/clock state.
// No arbitrary action names, object identifiers, data or request bodies.
export function scenarioPlan(options) {
  if (options === undefined) {
    return Object.freeze({ seed: null, paceMs: 0, stages: STAGES })
  }
  if (!exactKeys(options, ['seed', 'paceMs', 'counts']) ||
      !Number.isInteger(options.seed) || options.seed < 0 || options.seed > 0xffffffff ||
      !Number.isInteger(options.paceMs) || options.paceMs < 0 || options.paceMs > MAX_PACE_MS ||
      !exactKeys(options.counts, STAGES) ||
      STAGES.some(stage => !Number.isInteger(options.counts[stage]) ||
        options.counts[stage] < 0 || options.counts[stage] > MAX_PER_STAGE)) {
    throw new ProbeError('INVALID_SCENARIO')
  }
  const stages = STAGES.flatMap(stage => Array(options.counts[stage]).fill(stage))
  if (stages.length < 1 || stages.length > MAX_STAGES) {
    throw new ProbeError('INVALID_SCENARIO')
  }
  // Stable unsigned 32-bit LCG and Fisher-Yates; not a secret generator.
  let state = options.seed
  for (let index = stages.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const selected = Math.floor((state / 0x100000000) * (index + 1))
    ;[stages[index], stages[selected]] = [stages[selected], stages[index]]
  }
  return Object.freeze({ seed: options.seed, paceMs: options.paceMs, stages: Object.freeze(stages) })
}

// A fixed minimum interval between actions. Timing of the action itself begins
// after the wait. No retries, overlapping actions or catch-and-continue.
export function actionPacer(paceMs, sleep = delay) {
  let started = false
  return async () => {
    if (started && paceMs > 0) {
      await sleep(paceMs)
    }
    started = true
  }
}

// Each handler is a complete, independently checked create/use/cleanup cycle.
// Failures abort the whole plan and are reconciled by the existing journal.
export async function executeScenario(plan, handlers, notify = () => {}) {
  for (const [index, stage] of plan.stages.entries()) {
    const step = { stage, stageIndex: index + 1 }
    notify({ event: 'STAGE_START', ...step })
    await handlers[stage](step)
    notify({ event: 'STAGE_COMPLETE', ...step })
  }
}
